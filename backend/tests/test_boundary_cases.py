"""공고 원문 경계 사례 회귀 테스트

담당: ① 백엔드·판정
"""
import pytest

from app.services import condition_links
from app.services.condition_links import ConditionLink, alternative_groups
from app.services.judge import judge
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship


def _judge(base: str, scholarship_id: str, **changes):
    student = get_student(base).model_copy(update=changes)
    return judge(student, get_scholarship(scholarship_id), student_id=base)


def _reason(result, index: int):
    return result.reasons[index]


@pytest.mark.parametrize(("semester", "expected"), [
    (7, "met"),
    (8, "manual"),
    (9, "unmet"),
    (10, "manual"),
])
def test_ex024_ninth_semester_exclusion(semester, expected):
    result = _judge("VS-0007", "EX-2026-024", current_semester=semester, completed_semesters=semester - 1)
    assert _reason(result, 2).result == expected


def test_ex024_eighth_semester_is_not_concluded_ineligible():
    result = _judge("VS-0007", "EX-2026-024", current_semester=8, completed_semesters=7)
    assert result.status == "needs_check"
    assert any("9학기 진학자" in item for item in result.check_items)


def test_ex005_late_entrant_is_not_an_alternative_to_gpa():
    assert alternative_groups(get_scholarship("EX-2026-005")) == [[3, 5]]


def test_ex005_two_semester_credit_requirement_needs_check():
    result = _judge("VS-0001", "EX-2026-005", prev_semester_credits=15.0)
    reason = _reason(result, 4)
    assert reason.result == "manual"
    assert reason.label == "학기당 12학점 이상 이수"
    assert reason.operator == "manual" and reason.actual is None
    assert result.status == "needs_check"


def _link_met(monkeypatch, scholarship_id: str, index: int):
    links = dict(condition_links.load_links())
    cond = get_scholarship(scholarship_id).conditions[index]
    links[(scholarship_id, index)] = ConditionLink(
        scholarship_id=scholarship_id, condition_index=index, evidence=cond.evidence, action="map",
        field="degree", op="==", value="학부", rationale="테스트")
    monkeypatch.setattr(condition_links, "load_links", lambda path=None: links)


def test_ex005_late_entrant_met_does_not_waive_gpa(monkeypatch):
    _link_met(monkeypatch, "EX-2026-005", 6)
    result = _judge("VS-0001", "EX-2026-005")
    assert _reason(result, 6).result == "met"
    assert not _reason(result, 3).waived
    assert not any(r.waived for r in result.reasons)


def test_ex005_arts_path_waives_gpa_but_not_credits(monkeypatch):
    _link_met(monkeypatch, "EX-2026-005", 5)
    result = _judge("VS-0001", "EX-2026-005", prev_semester_credits=9.0)
    assert _reason(result, 3).waived
    assert not _reason(result, 4).waived and _reason(result, 4).result != "met"
    assert result.status != "eligible"
    assert any("12학점" in item or "학점" in item for item in result.check_items)


@pytest.mark.parametrize(("scholarship_id", "met_index", "waived_index"), [
    ("EX-2026-002", 1, 0),
    ("EX-2026-014", 1, 0),
])
def test_other_alternative_paths_waive_the_unselected_condition(
    monkeypatch, scholarship_id, met_index, waived_index,
):
    _link_met(monkeypatch, scholarship_id, met_index)
    result = _judge("VS-0001", scholarship_id)
    assert _reason(result, met_index).result == "met"
    assert _reason(result, waived_index).waived


@pytest.mark.parametrize(("majors", "expected"), [
    (["화공생명공학부"], "met"),
    (["인공지능공학부"], "met"),
    (["지능형전자시스템전공"], "met"),
    (["기계시스템학부"], "manual"),
    (["신소재물리전공"], "manual"),
    (["화공생명공학부", "기계시스템학부"], "met"),
    (["경영학부"], "unmet"),
])
def test_ex021_only_clear_major_matches_are_met(majors, expected):
    result = _judge("VS-0002", "EX-2026-021", majors=majors)
    assert _reason(result, 0).result == expected


def test_ex025_six_year_fifth_grader_meets_extended_year_exception():
    result = _judge("VS-0010", "EX-2026-025", current_year=5, current_semester=9, completed_semesters=8,
                    program_length_years=6)
    assert _reason(result, 3).result == "met"
    assert result.status == "needs_check"


def test_ex025_five_year_fourth_grader_meets_extended_year_exception():
    result = _judge("VS-0001", "EX-2026-025", current_year=4, current_semester=7, completed_semesters=6,
                    program_length_years=5)
    assert _reason(result, 3).result == "met"


def test_ex025_on_leave_after_first_year_is_not_ineligible():
    result = _judge("VS-0006", "EX-2026-025", current_year=1, current_semester=3, completed_semesters=2,
                    enrollment_status="휴학")
    assert _reason(result, 2).result == "met"
    assert _reason(result, 4).result == "met"


def test_ex025_first_semester_and_regular_fourth_year_are_ineligible():
    first_semester = _judge("VS-0009", "EX-2026-025")
    assert _reason(first_semester, 2).result == "unmet"
    assert _reason(first_semester, 4).result == "unmet"
    assert first_semester.status == "ineligible"

    fourth_year = _judge("VS-0011", "EX-2026-025")
    assert _reason(fourth_year, 3).result == "unmet"
    assert fourth_year.status == "ineligible"


def test_ex025_regular_second_grader_meets_grade():
    result = _judge("VS-0001", "EX-2026-025")
    assert _reason(result, 2).result == "met" and _reason(result, 3).result == "met"


def test_ex013_fourth_semester_student_meets():
    assert _reason(_judge("VS-0001", "EX-2026-013"), 0).result == "met"


def test_ex013_returning_student_after_four_semesters_is_not_ineligible():
    result = _judge("VS-0006", "EX-2026-013", current_semester=5, completed_semesters=4)
    assert _reason(result, 0).result == "manual"
    assert result.status == "needs_check"


@pytest.mark.parametrize("student_id", ["VS-0003", "VS-0009", "VS-0011"])
def test_ex013_students_far_from_fourth_semester_are_ineligible(student_id):
    result = _judge(student_id, "EX-2026-013")
    assert _reason(result, 0).result == "unmet"
    assert result.status == "ineligible"


@pytest.mark.parametrize(("bracket", "status", "expected"), [
    (3, [], "met"),
    (5, ["차상위"], "met"),
    (5, [], "unmet"),
])
def test_in004_income_or_near_poverty(bracket, status, expected):
    result = _judge("VS-0004", "IN-2026-004", income_bracket=bracket, special_status=status)
    assert _reason(result, 2).result == expected
    assert result.status == ("ineligible" if expected == "unmet" else "needs_check")


def test_ex009_graduate_student_is_not_covered_by_school_type_note():
    result = _judge("VS-0003", "EX-2026-009")
    assert _reason(result, 2).result == "unmet"
    assert result.status == "ineligible"


@pytest.mark.parametrize("student_id", ["VS-0003", "VS-0012"])
def test_ex001_document_exception_does_not_allow_current_leave(student_id):
    result = _judge(student_id, "EX-2026-001")
    assert _reason(result, 5).result == "unmet"
    assert result.status == "ineligible"


def test_in004_leave_of_absence_is_excluded():
    result = _judge("VS-0004", "IN-2026-004", enrollment_status="휴학")
    assert _reason(result, 3).result == "unmet"
    assert result.status == "ineligible"


def test_in004_fifth_semester_is_ineligible():
    result = _judge("VS-0004", "IN-2026-004", current_semester=5, completed_semesters=4)
    assert _reason(result, 1).result == "unmet"
    assert result.status == "ineligible"
