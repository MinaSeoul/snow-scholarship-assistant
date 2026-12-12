"""포털 학생 정보 가져오기(/profile/import)와 새 학생 필드(이메일·이번 학기 수강 학점·학번) 테스트

핵심: 가상 학생 13명 모두 "프로필 → 포털 항목 → 가져오기"를 거쳐 원래 프로필로 돌아오고, 동의하지 않으면 아무것도
처리하지 않으며, 주민등록번호·상세 주소는 받지도 남기지도 않는다.

담당: ① 백엔드·판정
"""
import logging
from datetime import date

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.models import VirtualStudent
from app.services import portal_import
from app.services.judge import FIELD_LABELS, judge
from app.services.mock_portal import get_student, list_students_from_files
from app.services.portal_import import (
    PortalImportError, PortalRecord, academic_fields_for, convert, expected_graduation_text, is_graduating,
    region_from_address, to_portal_record,
)
from tests.profile_factory import profile
from tests.scholarship_factory import cond, make

client = TestClient(app)

STUDENTS = list_students_from_files()
# 학기가 바뀌는 시기를 골고루: 2학기 중, 겨울(2학기 끝), 새 학기, 1학기 중
TODAYS = [date(2026, 12, 1), date(2027, 1, 20), date(2027, 3, 10), date(2026, 7, 1)]
PORTAL_FIELDS = [
    "student_id", "display_name", "email", "degree", "enrollment_status", "current_year", "current_semester",
    "completed_semesters", "college", "department", "majors", "academic_fields", "gpa_prev", "gpa_total",
    "gpa_prev_43", "gpa_total_43",
    "prev_semester_credits", "current_semester_credits", "is_graduating_semester", "program_length_years",
    "residence_region", "volunteer_hours", "scholarship_history",
]


def record(**overrides) -> dict:
    data = {"student_number": "VS-0001", "name": "가상 학생", "program": "학사"}
    data.update(overrides)
    return data


def post(consent: bool, rec: dict | None = None):
    body = {"consent": consent}
    if rec is not None:
        body["record"] = rec
    return client.post("/profile/import", json=body)


# ---------- 왕복: 프로필 → 포털 항목 → 가져오기 ----------

@pytest.mark.parametrize("today", TODAYS)
@pytest.mark.parametrize("student", STUDENTS, ids=[s.student_id for s in STUDENTS])
def test_every_virtual_student_survives_the_round_trip(student, today):
    imported = convert(to_portal_record(student, today=today), today=today).profile
    expected, actual = student.model_dump(), imported.model_dump()
    assert {k: actual[k] for k in PORTAL_FIELDS} == {k: expected[k] for k in PORTAL_FIELDS}


def test_fields_the_portal_does_not_give_stay_empty():
    outcome = convert(PortalRecord.model_validate(record()), today=date(2026, 12, 1))
    for name in portal_import.NOT_PROVIDED_BY_PORTAL:
        assert getattr(outcome.profile, name) is None
    assert outcome.not_provided == portal_import.NOT_PROVIDED_BY_PORTAL


def test_portal_record_never_carries_the_fields_the_portal_does_not_give():
    dumped = to_portal_record(STUDENTS[0], today=date(2026, 12, 1)).model_dump()
    assert not {"income_bracket", "nationality", "special_status", "employed", "activities"} & dumped.keys()


# ---------- 값 바꾸기 ----------

@pytest.mark.parametrize("program,degree", [("학사", "학부"), ("석사", "대학원"), ("박사", "대학원"), ("석박사통합", "대학원"), (None, None)])
def test_program_maps_to_degree(program, degree):
    rec = PortalRecord.model_validate(record(program=program))
    assert convert(rec, today=date(2026, 12, 1)).profile.degree == degree


def test_demo_students_are_marked_demo_and_real_student_numbers_are_not():
    assert convert(PortalRecord.model_validate(record(student_number="VS-0007")), today=date(2026, 12, 1)).profile.demo_only is True
    real = convert(PortalRecord.model_validate(record(student_number="2312345")), today=date(2026, 12, 1)).profile
    assert real.demo_only is False and real.student_id == "2312345"


@pytest.mark.parametrize("department,years", [("약학부", 6), ("소프트웨어학부", 4), (None, None)])
def test_program_length_follows_the_department(department, years):
    rec = PortalRecord.model_validate(record(department=department))
    assert convert(rec, today=date(2026, 12, 1)).profile.program_length_years == years


def test_academic_fields_are_derived_from_majors_in_a_fixed_order():
    assert academic_fields_for(["한국어문학부"]) == ["인문"]
    mixed = academic_fields_for(["한국어문학부", "화학과"])
    assert mixed == sorted(mixed, key=["인문", "자연", "예체능"].index) and set(mixed) == {"인문", "자연"}
    assert academic_fields_for(None) is None and academic_fields_for([]) is None


def test_unknown_major_leaves_the_field_empty_with_a_warning():
    outcome = convert(PortalRecord.model_validate(record(majors=["없는학과"])), today=date(2026, 12, 1))
    assert outcome.profile.academic_fields is None and outcome.profile.majors == ["없는학과"]
    assert any("전공 계열" in w for w in outcome.warnings)


# ---------- 주소: 시·도, 시·군·구까지만 ----------

@pytest.mark.parametrize("address,region", [
    ("서울특별시 성북구 삼선교로16길 20, 101동 302호", "서울특별시 성북구"),
    ("강원특별자치도 고성군 거진읍 거진리 1", "강원특별자치도 고성군"),
    ("세종특별자치시 한누리대로 2130", "세종특별자치시"),
    ("서울특별시", "서울특별시"),
    ("", None),
    (None, None),
])
def test_region_keeps_only_the_city_and_district(address, region):
    assert region_from_address(address) == region


def test_detail_address_is_not_kept_anywhere():
    outcome = convert(PortalRecord.model_validate(record(residence_address="서울특별시 성북구 삼선교로16길 20, 101동 302호")), today=date(2026, 12, 1))
    assert "삼선교로" not in outcome.profile.model_dump_json() and "302호" not in outcome.profile.model_dump_json()


def test_region_level_can_be_narrowed_to_the_city_only(monkeypatch):
    monkeypatch.setattr(portal_import, "REGION_PARTS", 1)
    assert region_from_address("서울특별시 성북구 삼선교로16길 20") == "서울특별시"


# ---------- 졸업 예정 시기 ----------

@pytest.mark.parametrize("today,expected,result", [
    (date(2026, 12, 1), "2027-02", True),    # 2학기(9월~2월) 중, 2월 졸업
    (date(2026, 12, 1), "2027-08", False),   # 다음 학기 졸업
    (date(2027, 1, 20), "2027-02", True),    # 겨울 방학: 아직 2학기
    (date(2027, 3, 10), "2027-08", True),    # 1학기(3~8월), 8월 졸업
    (date(2027, 3, 10), "2028-02", False),
    (date(2026, 7, 1), "2026-08", True),
    (date(2026, 7, 1), None, None),
])
def test_graduating_this_term(today, expected, result):
    assert is_graduating(expected, today)[0] is result


def test_a_graduation_date_in_the_past_is_not_guessed():
    graduating, warning = is_graduating("2026-02", date(2026, 12, 1))
    assert graduating is None and "이미 지나" in warning


@pytest.mark.parametrize("today", TODAYS)
def test_graduation_text_round_trips(today):
    for flag in (True, False, None):
        assert is_graduating(expected_graduation_text(flag, today), today)[0] is flag


# ---------- 새 학생 필드 ----------

@pytest.mark.parametrize("student_id", ["VS-0001", "RS-1234", "2312345", "123456", "1234567890"])
def test_student_id_formats_accepted(student_id):
    assert VirtualStudent.model_validate({"student_id": student_id, "display_name": "x"}).student_id == student_id


@pytest.mark.parametrize("student_id", ["12345", "12345678901", "ab1234567", "VS-001", "VS-12345", "ST-1234", "2312-345"])
def test_student_id_formats_rejected(student_id):
    with pytest.raises(ValidationError):
        VirtualStudent.model_validate({"student_id": student_id, "display_name": "x"})


@pytest.mark.parametrize("email", ["a@b.co", "minseo.kim@sookmyung.ac.kr", None])
def test_email_accepted(email):
    assert VirtualStudent.model_validate({"student_id": "VS-0001", "display_name": "x", "email": email}).email == email


@pytest.mark.parametrize("email", ["abc", "a@b", "a b@c.d", "@c.d", "a@@c.d"])
def test_email_rejected(email):
    with pytest.raises(ValidationError):
        VirtualStudent.model_validate({"student_id": "VS-0001", "display_name": "x", "email": email})


@pytest.mark.parametrize("credits,ok", [(0, True), (15, True), (40, True), (-1, False), (41, False)])
def test_current_semester_credits_range(credits, ok):
    data = {"student_id": "VS-0001", "display_name": "x", "current_semester_credits": credits}
    if ok:
        assert VirtualStudent.model_validate(data).current_semester_credits == credits
    else:
        with pytest.raises(ValidationError):
            VirtualStudent.model_validate(data)


def test_virtual_students_have_every_portal_value():
    """포털 연동 항목은 SSA에서 고칠 수 없으므로 가상 학생 데이터에 모두 들어 있어야 한다.
    포털에도 아직 없는 값(1학년 1학기 신입생의 직전 학기 평점)만 비어 있을 수 있다."""
    from app.services.profile_edits import PORTAL_FIELDS

    not_yet = {"gpa_prev", "gpa_total", "gpa_prev_43", "gpa_total_43"}
    for s in STUDENTS:
        assert s.email and s.email.endswith("@sookmyung.ac.kr"), s.student_id
        empty = {name for name in PORTAL_FIELDS if getattr(s, name) is None}
        freshman = s.current_year == 1 and s.completed_semesters == 0 and s.degree == "학부"
        assert empty <= (not_yet if freshman else set()), (s.student_id, empty)


def test_about_four_in_five_students_entered_ssa_fields():
    entered = [s for s in STUDENTS if any(getattr(s, name) is not None for name in portal_import.NOT_PROVIDED_BY_PORTAL)]
    assert 0.7 <= len(entered) / len(STUDENTS) <= 0.9
    assert any(all(getattr(s, name) is None for name in portal_import.NOT_PROVIDED_BY_PORTAL) for s in STUDENTS)


# ---------- 판정이 새 필드를 이해한다 ----------

NOTICE = make([cond("current_semester_credits", ">=", 12)], sid="C-1", source="external")


def test_judge_uses_current_semester_credits():
    assert judge(profile(current_semester_credits=15), NOTICE, student_id="VS-X").status == "eligible"
    low = judge(profile(current_semester_credits=9), NOTICE, student_id="VS-X")
    assert low.status == "ineligible" and "이번 학기 수강 학점" in low.reasons[0].message and "12학점" in low.reasons[0].message
    unknown = judge(profile(current_semester_credits=None), NOTICE, student_id="VS-X")
    assert unknown.status == "needs_check" and "current_semester_credits" in unknown.missing_fields


def test_condition_field_label_exists():
    assert FIELD_LABELS["current_semester_credits"] == "이번 학기 수강 학점"


# ---------- API: 동의 ----------

def test_without_consent_nothing_is_processed():
    body = post(False).json()
    assert body == {"mode": "general", "consented": False, "profile": None, "not_provided": [], "warnings": []}


def test_a_record_sent_with_a_refusal_is_ignored():
    body = post(False, record(name="홍길동", email="a@b.co")).json()
    assert body["mode"] == "general" and body["profile"] is None
    assert "홍길동" not in str(body) and "a@b.co" not in str(body)


def test_consent_without_a_record_is_rejected():
    assert post(True).status_code == 422


def test_import_with_consent_returns_a_personalized_profile():
    response = post(True, record(student_number="2312345", name="김숙명", email="s@sookmyung.ac.kr", grade=2,
                                 residence_address="서울특별시 용산구 청파로47길 100"))
    assert response.status_code == 200
    body = response.json()
    assert body["mode"] == "personalized" and body["consented"] is True
    assert body["profile"]["student_id"] == "2312345" and body["profile"]["demo_only"] is False
    assert body["profile"]["residence_region"] == "서울특별시 용산구" and body["profile"]["email"] == "s@sookmyung.ac.kr"
    assert "income_bracket" in body["not_provided"]


def test_invalid_values_return_the_reasons():
    response = post(True, record(gpa_prev=5.0, email="not-an-email"))
    assert response.status_code == 422
    issues = {i["field"] for i in response.json()["detail"]["issues"]}
    assert {"gpa_prev", "email"} <= issues


# ---------- API: 받지 않는 정보 ----------

@pytest.mark.parametrize("key", ["resident_registration_number", "ssn_prefix", "주민번호", "detail_address", "rrn"])
def test_social_security_numbers_and_detail_addresses_are_refused(key):
    response = post(True, record(**{key: "990101"}))
    assert response.status_code == 422 and "받지 않아요" in str(response.json())


def test_unknown_keys_are_refused():
    assert post(True, record(favorite_color="blue")).status_code == 422


def test_refused_even_when_consent_is_false():
    assert post(False, record(resident_registration_number="990101-2")).status_code == 422


# ---------- API: 가상 포털 기록 ----------

def test_virtual_portal_gives_a_record_in_portal_shape():
    body = client.get(f"/mock-portal/students/{STUDENTS[0].student_id}/record").json()
    assert body["student_number"] == STUDENTS[0].student_id and body["program"] in ("학사", "석사")
    assert "income_bracket" not in body and "special_status" not in body


def test_record_omits_unknown_values():
    sparse = to_portal_record(STUDENTS[0].model_copy(update={"degree": None}), today=date(2026, 12, 12))
    assert "program" not in sparse.model_dump(exclude_none=True)  # 학제를 모르면 만들어 내지 않는다


def test_unknown_student_record_is_404():
    assert client.get("/mock-portal/students/VS-9999/record").status_code == 404


@pytest.mark.parametrize("student", STUDENTS, ids=[s.student_id for s in STUDENTS])
def test_demo_loop_through_the_api_matches_the_stored_profile(student):
    rec = client.get(f"/mock-portal/students/{student.student_id}/record").json()
    imported = post(True, rec).json()["profile"]
    stored = client.get(f"/mock-portal/students/{student.student_id}").json()
    assert {k: imported[k] for k in PORTAL_FIELDS} == {k: stored[k] for k in PORTAL_FIELDS}


# ---------- 저장·기록하지 않는다 ----------

def test_nothing_is_stored_and_nothing_is_logged(caplog):
    caplog.set_level(logging.DEBUG)
    post(True, record(student_number="2399999", name="김비밀", email="secret@sookmyung.ac.kr",
                      residence_address="서울특별시 용산구 청파로47길 100"))
    assert get_student("2399999") is None  # 조회되는 곳에 저장되지 않았다
    for secret in ("김비밀", "secret@sookmyung.ac.kr", "청파로47길", "2399999"):
        assert secret not in caplog.text


def test_import_error_lists_issues():
    with pytest.raises(PortalImportError) as caught:
        convert(PortalRecord.model_validate(record(gpa_total=9.0)), today=date(2026, 12, 1))
    assert caught.value.issues and caught.value.issues[0][0] == "gpa_total"
