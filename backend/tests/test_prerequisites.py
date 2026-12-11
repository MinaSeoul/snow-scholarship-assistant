"""대전제(정규학기 재학) 검사 테스트

교내장학의 공통 조건: 일반 학부 1~8학기, 6년제 약학부 1~12학기. 지키지 않으면 미충족, 학기를 모르면 확인 필요,
지키는 학생에게는 아무것도 더하지 않는다.

담당: ① 백엔드·판정
"""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import mock_portal, scholarships
from app.services.judge import judge
from app.services.prerequisites import PREREQUISITES_PATH, SOURCE_PREFIX, check_prerequisites, max_semesters, load_rules
from app.snowchat.messages import build_context
from tests.profile_factory import profile
from tests.scholarship_factory import cond, make

client = TestClient(app)

INTERNAL = make([cond("degree", "==", "학부"), cond("gpa_total", ">=", 3.0)], sid="P-1", source="internal")
EXTERNAL = make([cond("degree", "==", "학부"), cond("gpa_total", ">=", 3.0)], sid="P-2", source="external")


def student(**updates):
    return profile("VS-0001", **updates)


def ninth(**updates):
    return student(current_semester=9, completed_semesters=8, current_year=5, **updates)


def reasons_of(result):
    return [r for r in result.reasons if (r.evidence and (r.evidence.source_id or "").startswith(SOURCE_PREFIX))]


# ---------- 지키지 않았을 때 ----------

def test_ninth_semester_is_ineligible_for_internal_scholarships():
    result = judge(ninth(), INTERNAL, student_id="VS-X")
    assert result.status == "ineligible" and result.label == "지원 불가"
    [reason] = reasons_of(result)
    assert reason.result == "unmet" and reason.type == "required"
    assert reason.field == "current_semester" and reason.required == 8 and reason.actual == 9
    assert reason.label == "정규학기 재학 (대전제)"
    assert "9학기" in reason.message and "8학기" in reason.message and "정규학기" in reason.message
    assert "내규 제2조" in reason.message and "공고 원문" in reason.message  # 근거 조항과 예외 안내
    assert reason.evidence.source_id == "prerequisite:regular-semesters"
    assert "정규학기 재학생에게 지급하는 것을 원칙" in reason.evidence.quote
    assert "장학금 지급에 관한 내규(2026.01.15) 제2조" in reason.evidence.quote


def test_prerequisite_comes_first_and_is_counted_in_the_summary():
    ok = judge(student(), INTERNAL, student_id="VS-X")
    late = judge(ninth(), INTERNAL, student_id="VS-X")
    assert late.reasons[0].field == "current_semester"
    assert late.summary.unmet == ok.summary.unmet + 1 and late.summary.total == ok.summary.total + 1
    assert late.summary.met == ok.summary.met  # 공고 조건의 판정은 그대로


def test_unmet_even_when_every_notice_condition_is_met():
    notice = make([cond("degree", "==", "학부")], sid="P-3", source="internal")
    assert judge(student(), notice, student_id="VS-X").status == "eligible"
    assert judge(ninth(), notice, student_id="VS-X").status == "ineligible"


@pytest.mark.parametrize("semester,expected", [(1, "ok"), (8, "ok"), (9, "unmet"), (12, "unmet")])
def test_regular_semester_boundary_for_four_year_students(semester, expected):
    result = judge(student(current_semester=semester, completed_semesters=semester - 1), INTERNAL, student_id="VS-X")
    assert bool(reasons_of(result)) is (expected == "unmet")


# ---------- 6년제 약학부 ----------

def test_pharmacy_students_get_twelve_semesters():
    pharmacy = profile("VS-0001", majors=["약학부"], current_semester=10, completed_semesters=9, current_year=5)
    assert pharmacy.program_length_years == 6
    assert reasons_of(judge(pharmacy, INTERNAL, student_id="VS-X")) == []
    assert max_semesters(load_rules()[0], pharmacy) == 12
    assert max_semesters(load_rules()[0], student()) == 8


# ---------- 적용 대상이 아닐 때 ----------

def test_external_scholarships_are_not_checked():
    result = judge(ninth(), EXTERNAL, student_id="VS-X")
    assert reasons_of(result) == []
    assert result.summary == judge(student(), EXTERNAL, student_id="VS-X").summary  # 학기만 다른 학생과 판정이 같다


def test_graduate_students_are_not_checked_until_the_rule_is_confirmed():
    assert reasons_of(judge(ninth(degree="대학원"), INTERNAL, student_id="VS-X")) == []


def test_unknown_degree_is_not_checked():
    assert check_prerequisites(student(degree=None, current_semester=9), INTERNAL) == []


# ---------- 예외 (내규 제2조 제1·2호) ----------

@pytest.mark.parametrize("keyword", ["산학연수", "GKS", "정부초청", "숙명글로벌인재", "조교장학", "명재대학원"])
def test_scholarships_the_rule_exempts_are_not_checked(keyword):
    notice = make([cond("degree", "==", "학부")], sid=f"{keyword}장학금", source="internal")
    assert keyword in notice.name
    result = judge(ninth(), notice, student_id="VS-X")
    assert reasons_of(result) == [] and result.status == "eligible"


def test_a_similar_looking_name_is_not_exempt():
    notice = make([cond("degree", "==", "학부")], sid="성적우수장학금", source="internal")
    assert reasons_of(judge(ninth(), notice, student_id="VS-X"))


def test_none_of_the_real_notices_is_exempt_today():
    from app.services.prerequisites import exemption_for

    rule = load_rules()[0]
    assert all(exemption_for(rule, n) is None for n in scholarships.load_scholarships_from_files().items)


# ---------- 학기를 모를 때 ----------

def test_current_semester_falls_back_to_completed_plus_one():
    assert reasons_of(judge(student(current_semester=None, completed_semesters=8), INTERNAL, student_id="VS-X"))[0].actual == 9
    assert reasons_of(judge(student(current_semester=None, completed_semesters=3), INTERNAL, student_id="VS-X")) == []


def test_unknown_semester_needs_a_check_and_is_reported_as_missing():
    result = judge(student(current_semester=None, completed_semesters=None), INTERNAL, student_id="VS-X")
    [reason] = reasons_of(result)
    assert reason.result == "missing" and reason.actual is None
    assert result.status == "needs_check" and "current_semester" in result.missing_fields
    assert "현재 학기 정보 없음" in result.check_items
    assert result.summary.missing >= 1 and result.summary.to_check >= 1


# ---------- 지키는 학생에게는 아무것도 더하지 않는다 ----------

def test_students_who_keep_the_rule_see_no_change_at_all():
    for current in (1, 4, 8):
        result = judge(student(current_semester=current, completed_semesters=current - 1), INTERNAL, student_id="VS-X")
        assert reasons_of(result) == []
        assert result.summary.total == len(INTERNAL.conditions)


# 대전제 시연용 9학기 학생. 나머지 가상 학생은 모두 8학기 이하라 대전제에 걸리지 않는다
NINTH_SEMESTER_STUDENT = "VS-0013"


def test_virtual_students_are_unaffected_on_the_real_notices():
    notices = scholarships.load_scholarships_from_files().items
    internal = [n for n in notices if n.source == "internal"]
    assert internal  # 교내 공고가 있어야 의미가 있다
    for s in mock_portal.list_students_from_files():
        if s.student_id == NINTH_SEMESTER_STUDENT:
            continue
        for notice in notices:
            assert reasons_of(judge(s, notice, student_id=s.student_id)) == [], (s.student_id, notice.id)


def test_the_ninth_semester_virtual_student_fails_only_internal_notices():
    s = mock_portal.get_student(NINTH_SEMESTER_STUDENT)
    assert s.current_semester == 9 and s.program_length_years == 4
    for notice in scholarships.load_scholarships_from_files().items:
        result = judge(s, notice, student_id=s.student_id)
        if notice.source == "internal":
            assert result.status == "ineligible", notice.id
            assert [r.evidence.source_id for r in reasons_of(result)] == ["prerequisite:regular-semesters"], notice.id
        else:
            assert reasons_of(result) == [], notice.id


def test_a_ninth_semester_student_fails_every_real_internal_notice_but_no_external_one():
    notices = scholarships.load_scholarships_from_files().items
    for notice in notices:
        result = judge(ninth(), notice, student_id="VS-X")
        if notice.source == "internal":
            assert result.status == "ineligible" and len(reasons_of(result)) == 1, notice.id
        else:
            assert reasons_of(result) == [], notice.id


# ---------- API·챗봇이 같은 결과를 쓴다 ----------

def test_judge_api_returns_the_prerequisite_reason(monkeypatch):
    monkeypatch.setattr("app.routers.judge.get_student", lambda student_id: ninth())
    notice = next(n for n in scholarships.load_scholarships_from_files().items if n.source == "internal")
    body = client.get("/judge", params={"student_id": "VS-X", "scholarship_id": notice.id}).json()
    assert body["status"] == "ineligible"
    first = body["reasons"][0]
    assert first["result"] == "unmet" and first["evidence"]["source_id"] == "prerequisite:regular-semesters"


def test_list_api_marks_internal_notices_ineligible(monkeypatch):
    monkeypatch.setattr("app.routers.judge.get_student", lambda student_id: ninth())
    items = client.get("/list", params={"student_id": "VS-X"}).json()["items"]
    internal_ids = {n.id for n in scholarships.load_scholarships_from_files().items if n.source == "internal"}
    assert all(i["status"] == "ineligible" for i in items if i["scholarship_id"] in internal_ids)


def test_chat_context_mentions_the_prerequisite():
    notice = next(n for n in scholarships.load_scholarships_from_files().items if n.source == "internal")
    context = build_context(judge(ninth(), notice, student_id="VS-X"))
    assert "정규학기" in context and "대전제" in context


# ---------- 규칙 데이터 ----------

def test_rule_file_is_well_formed():
    data = json.loads(PREREQUISITES_PATH.read_text(encoding="utf-8"))
    ids = [r["id"] for r in data["rules"]]
    assert ids and len(ids) == len(set(ids))
    for rule in data["rules"]:
        assert {"id", "title", "applies_to", "default_max_semesters", "semesters_per_program_year", "message", "evidence"} <= rule.keys()
        assert "{max}" in rule["message"] and "{current}" in rule["message"]
        assert rule["evidence"]["quote"] and rule["evidence"]["source"] and rule["evidence"]["clause"]
        for exemption in rule.get("exemptions", []):
            assert exemption["clause"] and exemption["quote"] and exemption["keywords"]
