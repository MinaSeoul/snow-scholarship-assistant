"""프로필 권한 분리(/profile/edits)와 개인정보 활용 동의 최초 1회(/profile/consent) 테스트

DB가 있을 때(SQLite 파일 DB, test_scraps와 같은 방식)와 없을 때(서버 메모리) 모두 확인한다.
담당: ① 백엔드·판정
"""
import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.services import consent as consent_service
from app.services import mock_portal, profile_edits
from app.services.portal_import import NOT_PROVIDED_BY_PORTAL

client = TestClient(app)
S1, S2 = "VS-0001", "VS-0002"


@pytest.fixture(autouse=True)
def clean_memory():
    consent_service.clear_memory()
    profile_edits.clear_memory()
    yield
    consent_service.clear_memory()
    profile_edits.clear_memory()


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


def put_edits(student_id, changes):
    return client.put("/profile/edits", params={"student_id": student_id}, json={"changes": changes})


# ---------- 항목 나누기 ----------

def test_fields_are_split_without_overlap():
    portal, ssa = set(profile_edits.PORTAL_FIELDS), set(profile_edits.SSA_FIELDS)
    assert ssa == set(NOT_PROVIDED_BY_PORTAL)
    assert not portal & ssa
    assert {"gpa_prev", "enrollment_status", "department", "email", "scholarship_history"} <= portal
    assert not set(profile_edits.IDENTITY_FIELDS) & (portal | ssa)


def test_read_edits_lists_sources():
    body = client.get("/profile/edits", params={"student_id": S1}).json()
    assert set(body["ssa_fields"]) == set(NOT_PROVIDED_BY_PORTAL)
    assert "gpa_prev" in body["portal_fields"]
    assert body["edited"] == [] and body["updated_at"] is None
    assert body["profile"]["student_id"] == S1


# ---------- 포털 항목 수정 거부 ----------

@pytest.mark.parametrize("field,value", [("gpa_prev", 4.5), ("enrollment_status", "휴학"), ("email", "x@y.kr")])
def test_portal_field_is_rejected(field, value):
    res = put_edits(S1, {field: value})
    assert res.status_code == 403
    assert res.json()["detail"]["issues"][0]["field"] == field
    assert mock_portal.get_student(S1).model_dump()[field] == mock_portal.get_portal_student(S1).model_dump()[field]


def test_identity_field_is_rejected():
    res = put_edits(S1, {"display_name": "다른 이름"})
    assert res.status_code == 403
    assert "식별" in res.json()["detail"]["issues"][0]["message"]


def test_mixed_request_saves_nothing():
    before = mock_portal.get_student(S1)
    res = put_edits(S1, {"income_bracket": 7, "gpa_prev": 4.5})
    assert res.status_code == 403
    after = mock_portal.get_student(S1)
    assert after.income_bracket == before.income_bracket and after.gpa_prev == before.gpa_prev


def test_unknown_field_and_bad_value_are_422():
    assert put_edits(S1, {"favorite_color": "보라"}).status_code == 422
    res = put_edits(S1, {"income_bracket": 99})
    assert res.status_code == 422
    assert res.json()["detail"]["issues"][0]["field"] == "income_bracket"
    assert put_edits(S1, {}).status_code == 422


def test_unknown_student_is_404():
    assert put_edits("VS-9999", {"income_bracket": 3}).status_code == 404
    assert client.get("/profile/edits", params={"student_id": "VS-9999"}).status_code == 404


# ---------- SSA 항목 저장 ----------

def test_ssa_fields_are_saved_and_used_everywhere():
    portal_gpa = mock_portal.get_student(S1).gpa_prev
    res = put_edits(S1, {"income_bracket": 8, "special_status": ["다자녀", " 다자녀 "], "activities": [" 교내 동아리 ", ""]})
    assert res.status_code == 200
    body = res.json()
    assert body["edited"] == ["income_bracket", "special_status", "activities"]
    assert body["updated_at"]
    assert body["profile"]["special_status"] == ["다자녀"]
    assert body["profile"]["activities"] == ["교내 동아리"]
    # 판정이 쓰는 학생 정보에 반영되고, 포털 항목은 그대로
    student = mock_portal.get_student(S1)
    assert student.income_bracket == 8 and student.gpa_prev == portal_gpa
    # 다른 학생에게는 영향 없음
    assert mock_portal.get_student(S2).income_bracket == mock_portal.get_portal_student(S2).income_bracket
    # 가상 포털이 주는 항목(포털 기록)에는 들어가지 않는다
    record = client.get(f"/mock-portal/students/{S1}/record").json()
    assert "income_bracket" not in record


def test_partial_update_keeps_other_fields_and_null_clears():
    put_edits(S1, {"income_bracket": 8, "employed": True})
    body = put_edits(S1, {"employed": None, "nationality": "  "}).json()
    assert body["profile"]["income_bracket"] == 8
    assert body["profile"]["employed"] is None  # 미입력으로 되돌림
    assert body["profile"]["nationality"] is None
    assert set(body["edited"]) == {"income_bracket", "employed", "nationality"}


def test_edits_survive_reseed(db):
    assert put_edits(S1, {"income_bracket": 9}).status_code == 200
    seed_from_files()  # 배포 서버 재시작과 같은 일
    assert mock_portal.get_student(S1).income_bracket == 9
    assert client.get("/profile/edits", params={"student_id": S1}).json()["edited"] == ["income_bracket"]


def test_judge_uses_edited_values(db):
    before = client.get("/list", params={"student_id": S1}).json()["counts"]
    put_edits(S1, {"income_bracket": 10, "special_status": [], "nationality": "베트남"})
    after = client.get("/list", params={"student_id": S1}).json()["counts"]
    assert before != after


# ---------- 개인정보 활용 동의 ----------

def read_consent(student_id):
    return client.get("/profile/consent", params={"student_id": student_id}).json()


def agree(student_id, value=True):
    return client.post("/profile/consent", params={"student_id": student_id}, json={"agree": value})


def test_consent_starts_empty_and_lists_purposes():
    body = read_consent(S1)
    assert body["consented"] is False and body["consented_at"] is None
    assert body["terms_version"] == consent_service.TERMS_VERSION
    joined = " ".join(body["purposes"])
    for purpose in ("맞춤 장학금 추천", "지원 편의", "외부 장학금 수혜 신고"):
        assert purpose in joined


def test_terms_need_no_student():
    body = client.get("/profile/consent/terms").json()
    assert body["terms_version"] == consent_service.TERMS_VERSION
    assert body["purposes"] == consent_service.PURPOSES and body["items"] == consent_service.ITEMS


def test_consent_once_then_skip():
    first = agree(S1).json()
    assert first["consented"] is True and first["consented_at"]
    assert read_consent(S1)["consented"] is True
    again = agree(S1).json()
    assert again["consented_at"] == first["consented_at"]  # 처음 동의한 시각을 그대로 둔다
    assert read_consent(S2)["consented"] is False


def test_disagree_is_not_saved():
    assert agree(S1, False).status_code == 422
    assert read_consent(S1)["consented"] is False


def test_consent_unknown_student_is_404():
    assert client.get("/profile/consent", params={"student_id": "VS-9999"}).status_code == 404


def test_consent_survives_reseed(db):
    agree(S1)
    seed_from_files()  # 시드는 virtual_students를 비우고 다시 넣는다
    assert read_consent(S1)["consented"] is True


def test_new_terms_version_asks_again(db, monkeypatch):
    agree(S1)
    monkeypatch.setattr(consent_service, "TERMS_VERSION", "2099-01-01")
    body = read_consent(S1)
    assert body["consented"] is False
    assert body["agreed_version"] != body["terms_version"]
    assert agree(S1).json()["agreed_version"] == "2099-01-01"
