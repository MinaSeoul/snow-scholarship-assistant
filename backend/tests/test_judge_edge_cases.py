"""판정 경계 사례 테스트: 공고 추출이 이상한 값을 내도 "지원 가능"이나 "미충족"으로 단정하지 않는다.

원칙: 코드가 안전하게 비교할 수 없는 값은 단정하지 않고 manual(확인 필요)로 둔다.

담당: ① 백엔드·판정
"""
import pytest
from scholarship_factory import cond, make, student

from app.services.judge import judge


def run(condition, **overrides):
    res = judge(student(**overrides), make([condition]), student_id="S")
    return res.status, res.reasons[0].result


# --- 타입이 맞지 않는 값 ----------------------------------------------------

def test_eq_with_string_vs_number_is_manual_not_unmet():
    # 공고 값이 "3"(문자)이고 학생 값이 3(숫자)이면 같은 값이라 단정할 수 없다
    assert run(cond("income_bracket", "==", "3")) == ("needs_check", "manual")


def test_in_with_string_options_for_number_field_is_manual():
    assert run(cond("current_semester", "in", ["5", "6"])) == ("needs_check", "manual")


def test_gte_on_bool_field_is_manual():
    # 불리언을 숫자(1)로 비교하지 않는다
    assert run(cond("is_graduating_semester", ">=", 1)) == ("needs_check", "manual")


def test_numeric_in_still_works_across_int_and_float():
    assert run(cond("prev_semester_credits", "in", [16])) == ("eligible", "met")
    assert run(cond("current_semester", "in", [5, 6])) == ("eligible", "met")


# --- 빈 값·빈 목록 ---------------------------------------------------------

def test_required_in_with_empty_list_is_manual_not_unmet():
    # 추출이 목록을 비워 내면 모든 학생이 미충족이 되므로 단정하지 않는다
    assert run(cond("enrollment_status", "in", [])) == ("needs_check", "manual")


def test_department_in_with_empty_string_option_does_not_match_everyone():
    # "" in "컴퓨터과학전공"은 True라서 모든 학생이 해당되어 버렸다
    assert run(cond("department", "in", [""])) == ("needs_check", "manual")


def test_empty_string_option_is_ignored_among_real_options():
    assert run(cond("department", "in", ["", "경영학부"])) == ("ineligible", "unmet")
    assert run(cond("department", "in", ["", "컴퓨터과학"])) == ("eligible", "met")


# --- 정보가 없는 학생 ------------------------------------------------------

@pytest.mark.parametrize("op,value", [(">=", 3.5), ("<=", 3.5), ("==", 4.0), ("in", [4.0])])
def test_missing_value_is_missing_for_every_operator(op, value):
    assert run(cond("gpa_prev", op, value), gpa_prev=None) == ("needs_check", "missing")


def test_student_object_without_the_attribute_is_missing():
    res = judge(object(), make([cond("gpa_prev", ">=", 3.5)]), student_id="S")
    assert res.status == "needs_check"
    assert res.missing_fields == ["gpa_prev"]


def test_missing_fields_are_listed_once():
    conds = [cond("gpa_prev", ">=", 3.5), cond("gpa_prev", "<=", 4.5, type="exclude")]
    res = judge(student(gpa_prev=None), make(conds), student_id="S")
    assert res.missing_fields == ["gpa_prev"]


# --- 같은 입력은 항상 같은 결과 -------------------------------------------

def test_judge_is_deterministic():
    sch = make([cond("gpa_prev", ">=", 3.5), cond("department", "in", ["컴퓨터과학"])])
    first = judge(student(), sch, student_id="S").model_dump()
    assert all(judge(student(), sch, student_id="S").model_dump() == first for _ in range(5))
