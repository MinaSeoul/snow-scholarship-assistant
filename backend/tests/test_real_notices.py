"""실제 공고 판정 검증: 😎가 수집한 실제 공고 9건(사본)으로 판정이 기대대로 도는지 확인한다.

데모 공고 1건이 아니라 실제 공고의 조건 모양(소득·학제·학점·전공·휴학 제외·예외 조항·사람 판단 조건)으로 본다.
공고 사본은 tests/fixtures/real_notices/ (README 참고). 학생은 테스트용 가상 값이다.

담당: ① 백엔드·판정
"""
import json
from pathlib import Path

import pytest
from scholarship_factory import student

from app.models import Scholarship
from app.services.judge import judge

FIXTURES = Path(__file__).parent / "fixtures" / "real_notices"


def _without_file_key(obj):
    """조건의 `file`(원문 파일명)은 아직 models.py에 없어서 읽을 때만 뺀다. models.py에 생기면 그대로 읽힌다."""
    if isinstance(obj, dict):
        return {k: _without_file_key(v) for k, v in obj.items() if k != "file"}
    if isinstance(obj, list):
        return [_without_file_key(v) for v in obj]
    return obj


def load(notice_id: str) -> Scholarship:
    data = json.loads((FIXTURES / f"{notice_id}.json").read_text(encoding="utf-8"))
    return Scholarship.model_validate(_without_file_key(data))


NOTICE_IDS = sorted(p.stem for p in FIXTURES.glob("*.json"))

# 조건이 모두 사람 판단(또는 코드로 가릴 수 없는 것)이라 누가 봐도 "확인 필요"여야 하는 공고
ALL_MANUAL = ["EX-YE-2026-001", "EX-YE-2026-004", "EX-YE-2026-005", "EX-YE-2026-016"]

STUDENTS = {
    "보통": {},
    "평점낮음": dict(gpa_prev=2.6, gpa_total=2.7),
    "경제학부": dict(department="경제학부", gpa_total=3.2, income_bracket=2, special_status=["차상위"]),
    "휴학중": dict(department="경영학부", enrollment_status="휴학"),
    "정보없음": dict(gpa_prev=None, gpa_total=None, income_bracket=None, completed_semesters=None,
                     degree=None, department=None, prev_semester_credits=None),
}


def run(notice_id: str, **overrides):
    return judge(student(**overrides), load(notice_id), student_id="S")


def results(res):
    return [r.result for r in res.reasons]


# --- 읽기·안정성 -----------------------------------------------------------

def test_fixtures_are_present():
    assert len(NOTICE_IDS) == 9


@pytest.mark.parametrize("notice_id", NOTICE_IDS)
def test_every_real_notice_loads(notice_id):
    notice = load(notice_id)
    assert notice.conditions, "조건이 비어 있지 않은 공고여야 해요"


@pytest.mark.parametrize("notice_id", NOTICE_IDS)
@pytest.mark.parametrize("who", STUDENTS)
def test_judge_runs_for_every_notice_and_student(notice_id, who):
    notice = load(notice_id)
    res = judge(student(**STUDENTS[who]), notice, student_id="S")
    assert res.status in ("eligible", "needs_check", "ineligible")
    assert len(res.reasons) == len(notice.conditions)
    for reason in res.reasons:
        assert reason.message


@pytest.mark.parametrize("notice_id", NOTICE_IDS)
@pytest.mark.parametrize("who", STUDENTS)
def test_same_input_gives_same_result(notice_id, who):
    first = judge(student(**STUDENTS[who]), load(notice_id), student_id="S")
    second = judge(student(**STUDENTS[who]), load(notice_id), student_id="S")
    assert first.model_dump() == second.model_dump()


@pytest.mark.parametrize("notice_id", NOTICE_IDS)
@pytest.mark.parametrize("who", STUDENTS)
def test_manual_required_condition_never_gives_eligible(notice_id, who):
    """사람이 확인해야 하는 필수 조건이 있으면 코드는 절대 "지원 가능"으로 단정하지 않는다."""
    notice = load(notice_id)
    has_manual_required = any(c.type == "required" and not c.judgeable for c in notice.conditions)
    res = judge(student(**STUDENTS[who]), notice, student_id="S")
    if has_manual_required:
        assert res.status != "eligible"


# --- 조건이 전부 사람 판단인 공고 --------------------------------------------

@pytest.mark.parametrize("notice_id", ALL_MANUAL)
@pytest.mark.parametrize("who", STUDENTS)
def test_all_manual_notices_always_need_check(notice_id, who):
    res = judge(student(**STUDENTS[who]), load(notice_id), student_id="S")
    assert res.status == "needs_check"
    assert "unmet" not in results(res)  # 정보가 없으면 missing, 있으면 met·manual. 미충족으로 단정하지 않는다


# --- IN-2026-001: 전공 목록, 휴학 제외 ----------------------------------------

def test_in_major_outside_list_is_ineligible():
    res = run("IN-2026-001")  # 컴퓨터과학전공
    assert res.status == "ineligible"
    assert res.reasons[0].result == "unmet"


def test_in_major_in_list_still_needs_manual_check():
    res = run("IN-2026-001", department="경제학부")
    assert res.status == "needs_check"  # 가정형편 조건은 사람이 확인
    assert res.reasons[0].result == "met"


def test_in_on_leave_is_excluded_even_when_major_matches():
    res = run("IN-2026-001", department="경영학부", enrollment_status="휴학")
    assert res.status == "ineligible"


def test_in_missing_major_is_needs_check_not_ineligible():
    res = run("IN-2026-001", department=None)
    assert res.status == "needs_check"
    assert res.reasons[0].result == "missing"


# --- EX-KOSAF-NS1-2026-2: 소득·학제·학점, 예외 조항 ---------------------------

def test_kosaf_numeric_conditions_met_but_manual_remains():
    res = run("EX-KOSAF-NS1-2026-2")
    assert res.status == "needs_check"
    assert results(res).count("met") == 3  # 학제, 소득구간, 이수 학점


def test_kosaf_graduate_student_is_ineligible():
    assert run("EX-KOSAF-NS1-2026-2", degree="대학원").status == "ineligible"


def test_kosaf_income_bracket_above_limit_is_ineligible():
    res = run("EX-KOSAF-NS1-2026-2", income_bracket=10)
    assert res.status == "ineligible"


def test_kosaf_low_credits_with_exception_is_not_ineligible():
    # 이수 학점 기준에는 예외 조항이 있어서 충족하지 못해도 미충족으로 단정하지 않는다
    res = run("EX-KOSAF-NS1-2026-2", prev_semester_credits=8)
    assert res.status == "needs_check"
    assert "unmet" not in results(res)


# --- EX-MIRAE-36: 예외가 많은 공고, 우대 조건 ---------------------------------

def test_mirae_exceptions_prevent_ineligible_on_low_gpa():
    res = run("EX-MIRAE-36", gpa_prev=2.5)
    assert res.status == "needs_check"


def test_mirae_exceptions_prevent_ineligible_on_high_income_bracket():
    res = run("EX-MIRAE-36", income_bracket=9)
    assert res.status == "needs_check"


def test_mirae_graduate_student_is_ineligible():
    assert run("EX-MIRAE-36", degree="대학원").status == "ineligible"


def test_mirae_preferred_condition_does_not_change_status():
    plain = run("EX-MIRAE-36")
    preferred_met = run("EX-MIRAE-36", special_status=["차상위"])
    assert plain.status == preferred_met.status == "needs_check"
    assert plain.reasons[-1].type == "preferred"
    assert plain.reasons[-1].result == "unmet"
    assert preferred_met.reasons[-1].result == "met"


# --- EX-YE-2026-029: 평점·이수 학기, 예외 조항 ---------------------------------

def test_ye029_low_total_gpa_is_ineligible():
    res = run("EX-YE-2026-029", gpa_total=3.0)
    assert res.status == "ineligible"


def test_ye029_missing_total_gpa_needs_check():
    res = run("EX-YE-2026-029", gpa_total=None)
    assert res.status == "needs_check"
    assert "missing" in results(res)


def test_ye029_few_semesters_with_exception_is_not_ineligible():
    res = run("EX-YE-2026-029", completed_semesters=1)
    assert res.status == "needs_check"


def test_ye029_graduate_student_is_ineligible():
    assert run("EX-YE-2026-029", degree="대학원").status == "ineligible"


# --- EX-YE-2026-028: 소득 조건이 사람 판단으로 저장된 경우 -----------------------

def test_ye028_income_bracket_marked_manual_is_not_judged_by_code():
    notice = load("EX-YE-2026-028")
    income = next(c for c in notice.conditions if c.field == "income_bracket")
    assert income.judgeable is False
    res = run("EX-YE-2026-028", income_bracket=1)
    reason = next(r for r in res.reasons if r.field == "income_bracket")
    assert reason.result == "manual"
    assert res.status == "needs_check"


# --- 요약 ------------------------------------------------------------------

def test_no_real_notice_makes_the_default_student_eligible():
    """현재 수집된 실제 공고 9건은 모두 사람 확인이 필요한 조건이 있어서 "지원 가능"이 나오지 않는다."""
    statuses = {nid: run(nid).status for nid in NOTICE_IDS}
    assert "eligible" not in statuses.values(), statuses
