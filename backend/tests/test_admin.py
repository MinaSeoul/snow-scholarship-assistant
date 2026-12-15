"""/admin (관리자 검수·수정) 테스트

핵심: 관리자가 고치고 승인하면 학생 목록·D-day·판정·챗봇 맥락이 같은 값으로 바뀌고,
승인 전 수정본과 숨긴(확인 필요) 공고는 학생에게 보이지 않는다.
DB가 필요한 기능이라 SQLite 파일 DB로 돌린다 (test_db_layer와 같은 방식).

담당: ① 백엔드·판정
"""
import pytest
from fastapi.testclient import TestClient

from app.db import repository, session
from app.db.seed import seed_from_files
from app.main import app
from app.routers.judge import read_dday, read_judge
from app.services import admin as admin_service
from app.services import mock_portal, scholarships
from app.services.admin_auth import TOKEN_TTL_SECONDS, issue_token, verify_token
from app.services.admin_edits import EditableFields, EditError, apply_fields, fields_from_scholarship
from app.snowchat.messages import build_context

client = TestClient(app)

SID = "EX-2026-025"  # 재단 마감 12/11, 조건: 학부 · 2~3학년 · 2학기 이상 · 평점 3.5 이상
OTHER = "IN-2026-004"
STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
BASE = {s.id: s for s in scholarships.load_scholarships_from_files().items}
PASSWORD = "test-pass-123"


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.delenv("ADMIN_ID", raising=False)
    monkeypatch.delenv("ADMIN_SECRET", raising=False)
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def auth(db):
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": PASSWORD}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def fields_of(scholarship_id: str, **changes) -> dict:
    data = fields_from_scholarship(BASE[scholarship_id]).model_dump()
    data.update(changes)
    return data


def set_conditions(scholarship_id: str, index: int, text: str) -> dict:
    data = fields_of(scholarship_id)
    data["conditions"][index] = text
    return data


def draft(auth, scholarship_id: str, data: dict):
    return client.put(f"/admin/scholarships/{scholarship_id}/draft", json=data, headers=auth)


def approve(auth, scholarship_id: str, note: str | None = None):
    return client.post(f"/admin/scholarships/{scholarship_id}/approve", json={"note": note or ""}, headers=auth)


def student_status(student_id: str, scholarship_id: str) -> str:
    return client.get("/judge", params={"student_id": student_id, "scholarship_id": scholarship_id}).json()["status"]


def list_ids(student_id: str = STUDENTS[0]) -> list[str]:
    return [i["scholarship_id"] for i in client.get("/list", params={"student_id": student_id}).json()["items"]]


# ---------- 로그인·토큰 ----------

def test_login_disabled_without_password(db, monkeypatch):
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    assert client.post("/admin/login", json={"admin_id": "AD-0001", "password": "x"}).status_code == 503
    assert client.get("/admin/scholarships", headers={"Authorization": "Bearer a.1.b"}).status_code == 503


def test_login_wrong_credentials(db):
    assert client.post("/admin/login", json={"admin_id": "AD-0001", "password": "nope"}).status_code == 401
    assert client.post("/admin/login", json={"admin_id": "AD-9999", "password": PASSWORD}).status_code == 401


def test_login_id_is_case_insensitive_and_returns_token(db):
    body = client.post("/admin/login", json={"admin_id": " ad-0001 ", "password": PASSWORD}).json()
    assert body["admin_id"] == "AD-0001" and body["token"] and body["expires_at"] > 0


def test_admin_endpoints_need_a_valid_token(db):
    assert client.get("/admin/scholarships").status_code == 401
    assert client.get("/admin/scholarships", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.get("/admin/scholarships", headers={"Authorization": "Basic abc"}).status_code == 401
    token, _ = issue_token()
    tampered = token[:-1] + ("0" if token[-1] != "0" else "1")
    assert client.get("/admin/scholarships", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401
    assert client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(SID)).status_code == 401
    assert client.post(f"/admin/scholarships/{SID}/approve", json={}).status_code == 401


def test_token_expires_and_is_bound_to_secret(db, monkeypatch):
    token, expires = issue_token(now=1_000_000)
    assert verify_token(token, now=1_000_000 + TOKEN_TTL_SECONDS - 1)
    assert not verify_token(token, now=expires)
    monkeypatch.setenv("ADMIN_SECRET", "another-secret")
    assert not verify_token(token, now=1_000_001)


# ---------- 목록·상세 ----------

def test_list_shows_every_notice_as_approved_at_first(auth):
    body = client.get("/admin/scholarships", headers=auth).json()
    assert body["count"] == len(BASE)
    assert body["counts"] == {"pending": 0, "approved": len(BASE), "changed": 0, "needs_check": 0}
    assert all(i["visible_to_students"] for i in body["items"])


def test_detail_has_base_notice_and_default_record(auth):
    body = client.get(f"/admin/scholarships/{SID}", headers=auth).json()
    assert body["scholarship"]["id"] == SID
    assert body["record"]["state"] == "approved"
    assert body["record"]["approved"] is None and body["record"]["draft"] is None
    assert body["record"]["history"] == []


def test_unknown_scholarship_is_404(auth):
    assert client.get("/admin/scholarships/EX-9999-999", headers=auth).status_code == 404
    assert draft(auth, "EX-9999-999", fields_of(SID)).status_code == 404
    assert approve(auth, "EX-9999-999").status_code == 404


def test_without_db_admin_endpoints_return_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    session.mark_ready(False)
    token, _ = issue_token()
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/admin/scholarships", headers=headers).status_code == 503
    assert client.get(f"/admin/scholarships/{SID}", headers=headers).status_code == 503
    assert client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(SID), headers=headers).status_code == 503


# ---------- 수정 → 승인 → 학생 화면 반영 ----------

def test_draft_is_not_visible_to_students_until_approved(auth):
    before = read_dday(SID).foundation.deadline
    response = draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-20T23:59"))
    assert response.status_code == 200 and response.json()["changed"] is True
    record = response.json()["record"]
    assert record["state"] == "changed" and record["draft"]["deadline_foundation"] == "2026-12-20T23:59"
    assert record["history"][0]["action"] == "edit"
    assert read_dday(SID).foundation.deadline == before  # 학생에게는 아직 이전 값


def test_same_draft_twice_reports_no_change(auth):
    data = fields_of(SID, quota="30명")
    assert draft(auth, SID, data).json()["changed"] is True
    again = draft(auth, SID, data).json()
    assert again["changed"] is False and len(again["record"]["history"]) == 1


def test_draft_equal_to_current_is_not_a_change(auth):
    response = draft(auth, SID, fields_of(SID))
    assert response.json()["changed"] is False
    assert response.json()["record"]["state"] == "approved"


def test_approving_a_new_deadline_changes_list_dday_judge_and_chat_context(auth):
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-20T23:59"))
    approved = approve(auth, SID, "재단이 마감을 연장했어요").json()["record"]
    assert approved["state"] == "approved" and approved["draft"] is None
    assert approved["approved"]["deadline_foundation"] == "2026-12-20T23:59"
    assert approved["changed_at"] and approved["last_verified_at"]
    assert [h["action"] for h in approved["history"]] == ["approve", "edit"]
    assert approved["history"][0]["note"] == "재단이 마감을 연장했어요"
    assert approved["history"][0]["changes"][0]["key"] == "deadline_foundation"

    # 학생 쪽 모든 경로가 같은 값
    assert read_dday(SID).foundation.deadline.startswith("2026-12-20T23:59")
    item = next(i for i in client.get("/list", params={"student_id": STUDENTS[0]}).json()["items"] if i["scholarship_id"] == SID)
    assert item["deadline_foundation"].startswith("2026-12-20T23:59")
    assert client.get(f"/scholarships/{SID}").json()["deadlines"]["foundation"].startswith("2026-12-20T23:59")
    context = build_context(read_judge(STUDENTS[0], SID), read_dday(SID).school, read_dday(SID).foundation)
    assert "2026-12-20 23:59" in context  # 챗봇이 받는 맥락 블록


def test_approved_condition_change_changes_the_judgment(auth):
    # 2~3학년 공고의 "2학년 이상"(조건 3번째)을 "4학년 이상"으로 고치면 2·3학년 학생은 미충족이 된다
    index = next(i for i, c in enumerate(BASE[SID].conditions) if c.field == "current_year" and c.op == ">=")
    before = {s: student_status(s, SID) for s in STUDENTS}
    draft(auth, SID, set_conditions(SID, index, "4"))
    assert {s: student_status(s, SID) for s in STUDENTS} == before  # 승인 전에는 그대로
    approve(auth, SID)
    after = {s: student_status(s, SID) for s in STUDENTS}
    changed = [s for s in STUDENTS if before[s] != after[s]]
    assert changed and all(after[s] == "ineligible" for s in changed)
    # 같은 학생의 /list와 /judge가 같다
    for student in changed:
        item = next(i for i in client.get("/list", params={"student_id": student}).json()["items"] if i["scholarship_id"] == SID)
        assert item["status"] == "ineligible"


def test_approve_without_draft_keeps_content_and_records_verification(auth):
    record = approve(auth, SID).json()["record"]
    assert record["state"] == "approved" and record["last_verified_at"]
    assert record["history"][0]["action"] == "approve" and record["history"][0]["changes"] == []
    assert record["changed_at"] is None


# ---------- 되돌리기 ----------

def test_discard_drops_the_draft_and_keeps_the_approved_version(auth):
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-20T23:59"))
    approve(auth, SID)
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-30T23:59"))
    record = client.post(f"/admin/scholarships/{SID}/discard", headers=auth).json()["record"]
    assert record["state"] == "approved" and record["draft"] is None
    assert record["approved"]["deadline_foundation"] == "2026-12-20T23:59"
    assert record["history"][0]["action"] == "discard"
    assert read_dday(SID).foundation.deadline.startswith("2026-12-20T23:59")


def test_discard_before_first_approval_returns_to_the_original(auth):
    original = read_dday(SID).foundation.deadline
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-30T23:59"))
    client.post(f"/admin/scholarships/{SID}/discard", headers=auth)
    assert read_dday(SID).foundation.deadline == original


def test_reapproving_back_to_original_values_restores_student_view(auth):
    original = read_dday(SID).foundation.deadline
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-20T23:59"))
    approve(auth, SID)
    draft(auth, SID, fields_of(SID))  # 원래 값으로 되돌려 쓰기
    approve(auth, SID)
    assert read_dday(SID).foundation.deadline == original


# ---------- 확인 필요(숨김) ----------

def test_flag_hides_the_notice_from_every_student_path(auth):
    assert SID in list_ids()
    response = client.post(f"/admin/scholarships/{SID}/flag", json={"note": "재단 홈페이지와 마감일이 달라요"}, headers=auth)
    assert response.json()["record"]["state"] == "needs_check"
    assert response.json()["record"]["history"][0]["note"] == "재단 홈페이지와 마감일이 달라요"
    assert SID not in list_ids()
    assert client.get(f"/scholarships/{SID}").status_code == 404
    assert client.get("/judge", params={"student_id": STUDENTS[0], "scholarship_id": SID}).status_code == 404
    assert client.get("/dday", params={"scholarship_id": SID}).status_code == 404
    assert SID not in client.get("/export", params={"student_id": STUDENTS[0], "include_closed": True, "include_ineligible": True}).json()["scholarship_ids"]
    # 관리자는 계속 볼 수 있다
    assert client.get(f"/admin/scholarships/{SID}", headers=auth).status_code == 200
    counts = client.get("/admin/scholarships", headers=auth).json()["counts"]
    assert counts["needs_check"] == 1


def test_approve_makes_a_flagged_notice_visible_again(auth):
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    approve(auth, SID)
    assert SID in list_ids()


def test_flag_needs_a_reason(auth):
    assert client.post(f"/admin/scholarships/{SID}/flag", json={"note": "  "}, headers=auth).status_code == 422
    assert SID in list_ids()


def test_editing_a_flagged_notice_keeps_it_hidden_until_approval(auth):
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    record = draft(auth, SID, fields_of(SID, quota="30명")).json()["record"]
    assert record["state"] == "needs_check" and record["draft"]["quota"] == "30명"  # 수정만으로는 다시 보이지 않는다
    assert SID not in list_ids()
    approve(auth, SID)  # 승인해야 다시 보인다
    assert SID in list_ids()


def test_editing_a_pending_notice_stays_pending(db):
    repository.save_edit(
        session.get_engine(), SID,
        {"state": "pending", "approved": None, "draft": None, "last_verified_at": None, "changed_at": None},
        {"at": "2026-11-30T00:00:00+00:00", "by": "t", "action": "flag", "note": "x", "changes": []},
    )
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": PASSWORD}).json()["token"]
    record = draft({"Authorization": f"Bearer {token}"}, SID, fields_of(SID, quota="30명")).json()["record"]
    assert record["state"] == "pending"
    assert SID not in list_ids()


# ---------- 값 검증 ----------

@pytest.mark.parametrize("changes", [
    {"deadline_foundation": "12월 20일"},
    {"recruit_start": "2026-13-40T10:00"},
    {"announce_at": "내일"},
    {"name": "   "},
    {"organization": ""},
    {"submit_url": "ftp://example.com"},
])
def test_invalid_values_are_rejected_and_nothing_is_saved(auth, changes):
    response = draft(auth, SID, fields_of(SID, **changes))
    assert response.status_code == 422 and response.json()["detail"]
    record = client.get(f"/admin/scholarships/{SID}", headers=auth).json()["record"]
    assert record["state"] == "approved" and record["draft"] is None and record["history"] == []


def test_condition_count_cannot_change(auth):
    data = fields_of(SID)
    data["conditions"] = data["conditions"][:-1]
    assert draft(auth, SID, data).status_code == 422
    data["conditions"] = data["conditions"] + ["a", "b"]
    assert draft(auth, SID, data).status_code == 422


def test_condition_values_must_match_their_type(auth):
    gpa = next(i for i, c in enumerate(BASE[SID].conditions) if c.field == "gpa_total")
    year = next(i for i, c in enumerate(BASE[SID].conditions) if c.field == "current_year" and c.op == ">=")
    assert draft(auth, SID, set_conditions(SID, gpa, "높음")).status_code == 422
    assert draft(auth, SID, set_conditions(SID, year, "2.5")).status_code == 422
    assert draft(auth, SID, set_conditions(SID, gpa, "3.8")).status_code == 200


def test_editing_one_notice_does_not_touch_another(auth):
    other_before = read_dday(OTHER).school
    draft(auth, SID, fields_of(SID, quota="30명"))
    approve(auth, SID)
    assert read_dday(OTHER).school == other_before
    assert client.get(f"/scholarships/{OTHER}").json()["name"] == BASE[OTHER].name


# ---------- 서버를 다시 시작해도, 기본 데이터가 바뀌어도 ----------

def test_edits_survive_reseed(auth):
    draft(auth, SID, fields_of(SID, deadline_foundation="2026-12-20T23:59"))
    approve(auth, SID)
    seed_from_files()  # 서버를 다시 시작할 때와 같다
    assert read_dday(SID).foundation.deadline.startswith("2026-12-20T23:59")
    history = client.get(f"/admin/scholarships/{SID}", headers=auth).json()["record"]["history"]
    assert [h["action"] for h in history] == ["approve", "edit"]


def test_unappliable_approved_version_falls_back_to_the_base_notice(db):
    # 기본 공고의 조건 수가 바뀌어 저장된 승인본을 적용할 수 없는 경우: 서비스는 계속하고 기본 공고를 쓴다
    stale = fields_of(SID)
    stale["conditions"] = stale["conditions"][:-1]
    repository.save_edit(
        session.get_engine(), SID,
        {"state": "approved", "approved": stale, "draft": None, "last_verified_at": None, "changed_at": None},
        {"at": "2026-11-30T00:00:00+00:00", "by": "t", "action": "approve", "note": None, "changes": []},
    )
    assert scholarships.get_scholarship(SID) == BASE[SID]
    assert SID in [s.id for s in scholarships.load_scholarships().items]


# ---------- 순수 로직 ----------

def test_every_real_notice_round_trips_through_the_editable_fields():
    for scholarship in BASE.values():
        assert apply_fields(scholarship, fields_from_scholarship(scholarship)) == scholarship, scholarship.id


def test_unchanged_condition_text_keeps_the_original_typed_value():
    scholarship = BASE[SID]
    fields = fields_from_scholarship(scholarship)
    applied = apply_fields(scholarship, fields)
    assert [c.value for c in applied.conditions] == [c.value for c in scholarship.conditions]
    assert [type(c.value) for c in applied.conditions] == [type(c.value) for c in scholarship.conditions]


def test_list_condition_values_are_split_on_commas():
    scholarship = next(s for s in BASE.values() if any(isinstance(c.value, list) and c.value for c in s.conditions))
    index = next(i for i, c in enumerate(scholarship.conditions) if isinstance(c.value, list) and c.value)
    fields = fields_from_scholarship(scholarship)
    fields.conditions[index] = "가, 나 , 다"
    new = apply_fields(scholarship, fields)
    assert new.conditions[index].value == ["가", "나", "다"]


def test_editing_condition_value_keeps_evidence_and_other_fields():
    scholarship = BASE[SID]
    index = next(i for i, c in enumerate(scholarship.conditions) if c.field == "gpa_total")
    fields = fields_from_scholarship(scholarship)
    fields.conditions[index] = "3.9"
    new = apply_fields(scholarship, fields)
    assert new.conditions[index].value == 3.9
    assert new.conditions[index].evidence == scholarship.conditions[index].evidence
    assert new.conditions[index].field == scholarship.conditions[index].field
    assert new.id == scholarship.id and new.documents == scholarship.documents


def test_edit_error_is_a_value_error():
    assert issubclass(EditError, ValueError)
    with pytest.raises(EditError):
        apply_fields(BASE[SID], EditableFields(name="", organization="x", conditions=[""] * len(BASE[SID].conditions)))


# ---------- 브라우저 ----------

def test_cors_preflight_allows_authorization_header():
    from app.config import cors_origins

    response = client.options(
        f"/admin/scholarships/{SID}/draft",
        headers={
            "Origin": cors_origins()[0],
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert response.status_code == 200
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


def test_approve_with_fields_leaves_one_history_entry(auth):
    res = client.post(
        f"/admin/scholarships/{SID}/approve", json={"fields": fields_of(SID, amount="777만원")}, headers=auth,
    )
    record = res.json()["record"]
    assert record["state"] == "approved" and record["approved"]["amount"] == "777만원"
    assert [h["action"] for h in record["history"]] == ["approve"]
    assert record["history"][0]["changes"][0]["after"] == "777만원"


def test_approve_with_invalid_fields_changes_nothing(auth):
    res = client.post(
        f"/admin/scholarships/{SID}/approve", json={"fields": fields_of(SID, contact_email="잘못된값")}, headers=auth,
    )
    assert res.status_code == 422
    body = client.get(f"/admin/scholarships/{SID}", headers=auth).json()
    assert body["record"]["history"] == [] and body["record"]["approved"] is None


def test_saved_at_is_set_only_while_a_draft_is_waiting(auth):
    def item():
        items = client.get("/admin/scholarships", headers=auth).json()["items"]
        return next(i for i in items if i["scholarship_id"] == SID)

    verified = item()["last_verified_at"]
    assert item()["saved_at"] is None
    client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(SID, amount="777만원"), headers=auth)
    assert item()["saved_at"] is not None and item()["last_verified_at"] == verified
    approve(auth, SID)
    assert item()["saved_at"] is None


def remove(auth, scholarship_id: str):
    return client.delete(f"/admin/scholarships/{scholarship_id}", headers=auth)


def flag_notice(auth, scholarship_id: str):
    return client.post(f"/admin/scholarships/{scholarship_id}/flag", json={"note": "삭제 예정"}, headers=auth)


def test_delete_needs_login(db):
    assert client.delete(f"/admin/scholarships/{SID}").status_code == 401


def test_visible_notice_must_be_hidden_before_delete(auth):
    assert remove(auth, SID).status_code == 422
    assert client.get(f"/admin/scholarships/{SID}", headers=auth).status_code == 200


def test_deleted_notice_stays_deleted_after_reseed(auth):
    flag_notice(auth, SID)
    assert remove(auth, SID).json() == {"deleted": SID}
    seed_from_files()
    assert client.get(f"/admin/scholarships/{SID}", headers=auth).status_code == 404
    assert client.get(f"/scholarships/{SID}").status_code == 404
    ids = [i["scholarship_id"] for i in client.get("/admin/scholarships", headers=auth).json()["items"]]
    assert SID not in ids and len(ids) == len(BASE) - 1


def test_deleted_notice_id_is_not_reused(auth):
    flag_notice(auth, SID)
    remove(auth, SID)
    assert SID in repository.read_all_scholarship_ids(session.get_engine())


def test_approved_documents_change_keeps_known_issuers_and_finds_new_ones(auth):
    base = BASE[SID].documents
    documents = [{"name": base[1].name, "required": True}, {"name": "재학증명서", "required": False}]
    changes = draft(auth, SID, fields_of(SID, documents=documents)).json()["record"]["history"][0]["changes"]
    assert any(c["key"] == "documents" and c["after"] == f"필수: {base[1].name}\n선택: 재학증명서" for c in changes)
    approve(auth, SID)
    saved = client.get(f"/scholarships/{SID}").json()["documents"]
    assert [(d["name"], d["required"]) for d in saved] == [(base[1].name, True), ("재학증명서", False)]
    assert saved[0]["issuer_id"] == base[1].issuer_id and saved[1]["issuer_id"]


def test_fields_without_documents_keep_the_notice_documents():
    fields = fields_from_scholarship(BASE[SID]).model_copy(update={"documents": None})
    assert apply_fields(BASE[SID], fields).documents == BASE[SID].documents


def test_editing_source_category_link_method_and_recommendation(auth):
    changes = dict(source="internal", category="기타", source_url="https://example.com/notice", method="visit", recommendation="yes", recommendation_from="학과장")
    record = draft(auth, SID, fields_of(SID, **changes)).json()["record"]
    labels = {c["label"] for c in record["history"][0]["changes"]}
    assert {"구분", "유형", "공고 원문 링크", "제출 방법", "추천서", "추천인"} <= labels
    approve(auth, SID)
    saved = client.get(f"/scholarships/{SID}").json()
    assert (saved["source"], saved["category"], saved["source_url"], saved["application"]["method"]) == ("internal", "기타", "https://example.com/notice", "visit")
    assert saved["application"]["recommendation"] == {"required": True, "from": "학과장"}


def test_bad_source_url_is_refused(auth):
    res = draft(auth, SID, fields_of(SID, source_url="example.com"))
    assert res.status_code == 422 and "공고 원문 링크" in res.text


def test_old_drafts_without_new_fields_keep_the_notice_values():
    fields = EditableFields(**{k: v for k, v in fields_from_scholarship(BASE[SID]).model_dump().items() if k not in {"source", "category", "source_url", "method", "recommendation", "recommendation_from", "documents"}})
    assert apply_fields(BASE[SID], fields) == BASE[SID]


def test_approved_forms_change_shows_the_form_to_students(auth):
    forms = [{"name": "신청서", "required": True, "file": "EX-2026-025_guide.pdf"}, {"name": "온라인 양식", "required": False, "download_url": "https://example.com/form"}]
    changes = draft(auth, SID, fields_of(SID, forms=forms)).json()["record"]["history"][0]["changes"]
    assert any(c["key"] == "forms" and "[필수] 신청서 (EX-2026-025_guide.pdf)" in c["after"] for c in changes)
    approve(auth, SID)
    saved = client.get(f"/scholarships/{SID}").json()["application"]["forms"]
    assert [(f["name"], f["raw_file"], f["download_url"]) for f in saved] == [("신청서", "EX-2026-025_guide.pdf", None), ("온라인 양식", None, "https://example.com/form")]


def test_form_link_must_be_a_web_address(auth):
    res = draft(auth, SID, fields_of(SID, forms=[{"name": "신청서", "download_url": "javascript:alert(1)"}]))
    assert res.status_code == 422 and "양식 링크" in res.text


def test_admin_can_add_remove_and_retype_conditions(auth):
    base = client.get(f"/scholarships/{SID}").json()["conditions"]
    first = fields_of(SID)["conditions"][0]
    condition_list = [
        {"source": 0, "type": "exclude", "text": first},
        {"type": "preferred", "text": "봉사활동 100시간 이상"},
    ]
    changes = draft(auth, SID, fields_of(SID, condition_list=condition_list)).json()["record"]["history"][0]["changes"]
    assert any(c["key"] == "conditions" and "[우대] 봉사활동 100시간 이상" in c["after"] for c in changes)
    approve(auth, SID)
    saved = client.get(f"/scholarships/{SID}").json()["conditions"]
    assert len(saved) == 2
    assert saved[0]["type"] == "exclude" and saved[0]["field"] == base[0]["field"] and saved[0]["evidence"] == base[0]["evidence"]
    assert saved[1]["type"] == "preferred" and saved[1]["op"] == "manual" and saved[1]["value"] == "봉사활동 100시간 이상"


def test_conditions_cannot_all_be_removed(auth):
    res = draft(auth, SID, fields_of(SID, condition_list=[{"type": "required", "text": "  "}]))
    assert res.status_code == 422 and "하나 이상" in res.text


def test_approved_prep_info_reaches_students(auth):
    prep = {
        "purpose": "지역 인재 육성",
        "evaluation_points": ["리더십", " "],
        "evaluation": [{"item": "서류", "weight": 60}],
        "essays": [{"title": "지원 동기", "prompt": "지원 동기를 적으세요", "limit": "500자 이내"}, {"prompt": "  "}],
        "writing_rules": ["A4 2쪽 이내"],
        "ai_policy": "AI로 쓴 글은 불합격",
    }
    changes = draft(auth, SID, fields_of(SID, prep=prep)).json()["record"]["history"][0]["changes"]
    assert {c["label"] for c in changes} >= {"장학 취지", "자기소개서 문항", "AI 활용 규정"}
    approve(auth, SID)
    s = client.get(f"/scholarships/{SID}").json()
    assert s["purpose"] == "지역 인재 육성" and s["evaluation_points"] == ["리더십"]
    app = s["application"]
    assert app["essays"] == [{"title": "지원 동기", "prompt": "지원 동기를 적으세요", "summary": None, "limit": "500자 이내"}]
    assert app["evaluation"] == [{"item": "서류", "weight": 0.6}]
    assert app["writing_rules"] == ["A4 2쪽 이내"] and app["ai_policy"] == "AI로 쓴 글은 불합격"


def test_essay_summary_survives_admin_prep_edit_unless_prompt_changes():
    """화면이 summary를 모르고 보내도 원문이 그대로면 기존 요약을 지키고, 원문을 고치면 요약을 비운다 (화면이 원문을 줄여 보여 줌)."""
    from app.services.admin_edits import EssayEntry, PrepInfo, apply_prep

    base = {"application": {"essays": [{"title": "학업 계획서", "prompt": "앞으로의 학업 계획을 구체적으로 기재하시기 바랍니다.", "summary": "구체적인 학업 계획", "limit": None}]}}
    kept = PrepInfo(essays=[EssayEntry(title="학업 계획서", prompt="앞으로의 학업 계획을 구체적으로 기재하시기 바랍니다.")])
    apply_prep(base, kept)
    assert base["application"]["essays"][0]["summary"] == "구체적인 학업 계획"

    changed = PrepInfo(essays=[EssayEntry(title="학업 계획서", prompt="학업 계획과 연구 계획을 쓰세요.")])
    apply_prep(base, changed)
    assert "summary" not in base["application"]["essays"][0]

    explicit = PrepInfo(essays=[EssayEntry(prompt="학업 계획", summary="학업 계획")])
    apply_prep(base, explicit)
    assert base["application"]["essays"][0]["summary"] == "학업 계획"


def test_admin_can_regroup_and_set_posted_date(auth):
    groups = client.get("/admin/groups", headers=auth).json()["items"]
    daesan = next(g for g in groups if g["group_id"] == "DAESAN-SCHOLARSHIP")
    assert daesan["rounds"] >= 2 and any(g["group_id"] == BASE[SID].group_id for g in groups)
    changes = draft(auth, SID, fields_of(SID, group_id="DAESAN-SCHOLARSHIP", posted_at="2026-11-01")).json()["record"]["history"][0]["changes"]
    assert {c["label"] for c in changes} >= {"같은 장학 묶음", "공고 게시일"}
    approve(auth, SID)
    s = client.get(f"/scholarships/{SID}").json()
    assert s["group_id"] == "DAESAN-SCHOLARSHIP" and s["posted_at"] == "2026-11-01"


def test_group_id_must_be_simple_text(auth):
    res = draft(auth, SID, fields_of(SID, group_id="대산 장학"))
    assert res.status_code == 422 and "같은 장학 묶음" in res.text


def test_file_label_shows_to_students(auth):
    name = next(a["name"] for a in client.get(f"/scholarships/{SID}").json()["attachments"])
    changes = draft(auth, SID, fields_of(SID, file_labels={name: "모집 요강"})).json()["record"]["history"][0]["changes"]
    assert any(c["label"] == "파일 이름" and "모집 요강" in c["after"] for c in changes)
    approve(auth, SID)
    labels = {a["name"]: a["label"] for a in client.get(f"/scholarships/{SID}").json()["attachments"]}
    assert labels[name] == "모집 요강"


def test_empty_saved_body_keeps_notice_body():
    base = scholarships.load_scholarships_from_files().items[0]
    fields = fields_from_scholarship(base).model_copy(update={"notice_text": ""})
    assert base.notice_text
    assert apply_fields(base, fields).notice_text == base.notice_text


def test_old_approved_conditions_do_not_break_admin_list(auth):
    approved = fields_of(SID)
    approved["conditions"] = approved["conditions"][:-1]
    repository.save_edit(
        session.get_engine(), SID,
        {"state": "approved", "approved": approved, "draft": None, "last_verified_at": None, "changed_at": None},
        {"at": "2026-11-30T00:00:00+00:00", "by": "t", "action": "approve", "note": None, "changes": []},
    )
    response = client.get("/admin/scholarships", headers=auth)
    assert response.status_code == 200
    assert SID in [i["scholarship_id"] for i in response.json()["items"]]
    assert SID in list_ids()
    record = client.get(f"/admin/scholarships/{SID}", headers=auth).json()["record"]
    assert len(record["approved"]["conditions"]) == len(BASE[SID].conditions)


def test_old_saved_edit_shows_notice_body(auth):
    approved = fields_of(SID, notice_text="")
    repository.save_edit(
        session.get_engine(), SID,
        {"state": "approved", "approved": approved, "draft": approved, "last_verified_at": None, "changed_at": None},
        {"at": "2026-11-30T00:00:00+00:00", "by": "t", "action": "approve", "note": None, "changes": []},
    )
    record = client.get(f"/admin/scholarships/{SID}", headers=auth).json()["record"]
    assert record["approved"]["notice_text"] == record["draft"]["notice_text"] == BASE[SID].notice_text
