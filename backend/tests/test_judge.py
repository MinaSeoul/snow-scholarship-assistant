"""판정 테스트

담당: ① 백엔드·판정
"""
import pytest
from fastapi.testclient import TestClient
from scholarship_factory import cond, make, manual, student

from app.main import app
from app.models import ConditionReason
from app.services.judge import aggregate_status, judge
from app.services.scholarships import get_scholarship
from profile_factory import profile

client = TestClient(app)


def run(conditions, **overrides):
    return judge(student(**overrides), make(conditions), student_id="S")


def results(res):
    return [r.result for r in res.reasons]


@pytest.mark.parametrize(
    "sid,status", [("VS-0001", "needs_check"), ("VS-0005", "needs_check"), ("VS-0012", "ineligible")]
)
def test_students_via_api(sid, status):
    res = client.get("/judge", params={"student_id": sid, "scholarship_id": "EX-2026-017"})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == status
    assert body["summary"]["total"] == 2
    assert body["scholarship_name"] == "2027년도 제2기 장학생 모집 공고"


def test_response_shape():
    body = client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "EX-2026-017"}).json()
    assert set(body) == {
        "student_id", "scholarship_id", "scholarship_name", "status", "label",
        "summary", "reasons", "missing_fields", "check_items",
    }
    assert set(body["summary"]) == {"met", "unmet", "missing", "manual", "waived", "total", "to_check", "auto_cleared"}
    assert set(body["reasons"][0]) == {
        "field", "type", "label", "operator", "required", "actual", "result", "message", "evidence", "waived",
        "check_key", "checked_by_student",
    }
    assert set(body["reasons"][0]["evidence"]) == {"quote", "page", "source_id", "file"}
    assert all(r["type"] == "required" for r in body["reasons"])


def test_missing_department_listed():
    body = judge(profile(majors=None), get_scholarship("IN-2026-002"), student_id="VS-0001")
    assert body.missing_fields == ["department"]
    assert body.label == "확인 전"
    field = next(r for r in body.reasons if r.field == "department")
    assert field.result == "missing" and field.operator == "in"
    assert field.required == ["경제학부", "경영학부"] and field.actual is None and field.label == "학과"


def test_not_found():
    p = {"student_id": "VS-9999", "scholarship_id": "EX-2026-017"}
    assert client.get("/judge", params=p).status_code == 404
    p = {"student_id": "VS-0001", "scholarship_id": "NOPE"}
    assert client.get("/judge", params=p).status_code == 404


# --- 필수 조건 ---------------------------------------------------------------

def test_unmet_beats_missing():
    conds = [cond("gpa_prev", ">=", 3.5), cond("enrollment_status", "==", "재학")]
    assert run(conds, gpa_prev=None, enrollment_status="휴학").status == "ineligible"


def test_gpa_boundary_is_inclusive():
    conds = [cond("gpa_prev", ">=", 3.5)]
    assert run(conds, gpa_prev=3.5).status == "eligible"
    assert run(conds, gpa_prev=3.49).status == "ineligible"


def test_lte_operator():
    conds = [cond("income_bracket", "<=", 8)]
    assert run(conds, income_bracket=8).status == "eligible"
    assert run(conds, income_bracket=9).status == "ineligible"
    assert run(conds, income_bracket=0).status == "eligible"  # 0구간도 값이 있는 것
    assert run(conds, income_bracket=None).status == "needs_check"
    assert run(conds, income_bracket=11).status == "needs_check"
    assert run(conds, income_bracket=11).missing_fields == ["income_bracket"]


def test_in_operator():
    conds = [cond("current_semester", "in", [3, 4])]
    assert run(conds, current_semester=2).status == "ineligible"
    assert run(conds, current_semester=4).status == "eligible"


def test_not_in_operator():
    conds = [cond("enrollment_status", "not_in", ["휴학", "자퇴"])]
    assert run(conds, enrollment_status="재학").status == "eligible"
    assert run(conds, enrollment_status="휴학").status == "ineligible"


def test_department_matches_faculty_name():
    conds = [cond("department", "in", ["경제학부", "경영학부"])]
    assert run(conds, department="경제학부").status == "eligible"
    assert run(conds, department="경영학부 경영학전공").status == "eligible"
    assert run(conds, department="컴퓨터과학전공").status == "ineligible"
    assert run(conds, department=None).status == "needs_check"


def test_bool_operator():
    assert run([cond("employed", "bool", True)], employed=True).status == "eligible"
    assert run([cond("employed", "bool", True)], employed=False).status == "ineligible"
    assert run([cond("employed", "bool", False)], employed=False).status == "eligible"
    assert run([cond("employed", "bool", True)], employed=None).status == "needs_check"


def test_list_field_uses_any_match_and_empty_list_is_known():
    conds = [cond("special_status", "in", ["기초생활수급", "차상위"])]
    assert run(conds, special_status=["다자녀", "차상위"]).status == "eligible"
    # [] 는 "확인된 해당 없음", None 은 "정보 없음"
    assert run(conds, special_status=[]).status == "ineligible"
    assert run(conds, special_status=None).status == "needs_check"


# --- 제외 조건 ---------------------------------------------------------------

def test_exclude_condition_inverts():
    conds = [cond("enrollment_status", "in", ["휴학", "휴학 예정"], type="exclude")]
    res = run(conds, enrollment_status="재학")
    assert results(res) == ["met"] and res.status == "eligible"
    assert "제외 대상" in res.reasons[0].message and "아니에요" in res.reasons[0].message
    res = run(conds, enrollment_status="휴학")
    assert results(res) == ["unmet"] and res.status == "ineligible"
    assert "해당해요" in res.reasons[0].message
    assert res.reasons[0].type == "exclude"


def test_exclude_with_missing_value_needs_check():
    conds = [cond("enrollment_status", "in", ["휴학"], type="exclude")]
    res = run(conds, enrollment_status=None)
    assert results(res) == ["missing"] and res.status == "needs_check"
    assert res.missing_fields == ["enrollment_status"]


# --- 우대 조건 ---------------------------------------------------------------

def test_preferred_never_changes_status():
    conds = [
        cond("enrollment_status", "==", "재학"),
        cond("special_status", "in", ["차상위"], type="preferred"),
        cond("volunteer_hours", ">=", 100, type="preferred"),
    ]
    res = run(conds, special_status=["차상위"], volunteer_hours=12)
    assert results(res) == ["met", "met", "unmet"]
    assert res.status == "eligible"
    # 우대 조건의 정보가 비어 있어도 확인 필요가 되지 않는다
    res = run(conds, special_status=None, volunteer_hours=None)
    assert results(res) == ["met", "missing", "missing"]
    assert res.status == "eligible"


# --- 사람 판단(manual) -------------------------------------------------------

def test_manual_condition_is_manual_and_needs_check():
    res = run([cond("enrollment_status", "==", "재학"), manual("가정형편이 어려운 학생")])
    assert results(res) == ["met", "manual"]
    assert res.status == "needs_check"
    assert res.missing_fields == []  # manual은 학생이 입력할 정보가 아니다
    assert res.reasons[1].label == "가정형편이 어려운 학생"
    assert res.reasons[1].evidence.quote == "원문 문구"
    assert res.summary.manual == 1


def test_manual_exclude_does_not_make_status_eligible():
    res = run([cond("enrollment_status", "==", "재학"), manual("수혜횟수 초과", type="exclude")])
    assert res.status == "needs_check"


def test_unmet_beats_manual():
    res = run([cond("gpa_prev", ">=", 3.5), manual("면담")], gpa_prev=2.0)
    assert res.status == "ineligible"


def test_judgeable_false_is_not_calculated_even_with_field():
    res = run([cond("gpa_prev", ">=", 3.5, judgeable=False)], gpa_prev=1.0)
    assert results(res) == ["manual"] and res.status == "needs_check"


def test_long_manual_label_is_not_shortened():
    res = run([manual("가" * 100)])
    assert res.reasons[0].label == "가" * 100
    assert res.check_items == ["가" * 100]


def test_type_mismatch_becomes_manual():
    res = run([cond("gpa_prev", ">=", 3.5)], gpa_prev="미입력")
    assert results(res) == ["manual"]


# --- 예외 조항 ---------------------------------------------------------------

def test_unmet_with_exception_becomes_manual():
    conds = [cond("prev_semester_credits", ">=", 12, exception="신입생은 첫 학기 미적용")]
    res = run(conds, prev_semester_credits=9)
    assert results(res) == ["manual"] and res.status == "needs_check"
    assert "예외 조항" in res.reasons[0].message and "신입생은 첫 학기 미적용" in res.reasons[0].message
    assert res.reasons[0].actual == 9


def test_met_with_exception_stays_met():
    conds = [cond("prev_semester_credits", ">=", 12, exception="신입생은 첫 학기 미적용")]
    assert results(run(conds, prev_semester_credits=15)) == ["met"]


def test_exclude_hit_with_exception_becomes_manual():
    conds = [cond("enrollment_status", "in", ["휴학"], type="exclude", exception="복학 예정자는 예외")]
    assert results(run(conds, enrollment_status="휴학")) == ["manual"]


# --- 집계 규칙 ---------------------------------------------------------------

def _reason(result, type_="required"):
    return ConditionReason(field="gpa_prev", type=type_, result=result, message="m", label="l")


def test_aggregate_status_rules():
    assert aggregate_status([_reason("met")]) == "eligible"
    assert aggregate_status([_reason("met"), _reason("missing")]) == "needs_check"
    assert aggregate_status([_reason("met"), _reason("manual")]) == "needs_check"
    assert aggregate_status([_reason("missing"), _reason("unmet")]) == "ineligible"
    assert aggregate_status([]) == "eligible"


def test_preferred_conditions_do_not_affect_aggregate():
    reasons = [_reason("met"), _reason("unmet", "preferred"), _reason("missing", "preferred")]
    assert aggregate_status(reasons) == "eligible"
    assert aggregate_status([_reason("met"), _reason("unmet", "exclude")]) == "ineligible"


def test_no_conditions_asks_for_a_check():
    # 이전에는 "조건이 없으면 지원 가능"으로 두었지만, 조건을 읽지 못한 공고도 같은 모양이라 확인 전으로 바꿨다
    assert run([]).status == "needs_check"


# --- 샘플 공고와 같은 패턴 ----------------------------------------------------

def test_sample_style_internal_notice():
    """교내 공고 예: 학과(필수) + 휴학 제외 + 사람 판단 1건"""
    conds = [
        cond("department", "in", ["경제학부", "경영학부"]),
        cond("enrollment_status", "in", ["휴학", "휴학 예정"], type="exclude"),
        manual("가정형편이 어려운 학생"),
    ]
    res = run(conds, department="경제학부", enrollment_status="재학")
    assert results(res) == ["met", "met", "manual"] and res.status == "needs_check"
    res = run(conds, department="컴퓨터과학전공")
    assert res.status == "ineligible"


# --- 메시지 ------------------------------------------------------------------

def test_message_particles_and_number_format():
    res = run([cond("degree", "==", "학부"), cond("gpa_prev", ">=", 3.0)], gpa_prev=2.6)
    assert res.reasons[0].message == "학제 학부는 기준(학부)을 충족해요."
    assert res.reasons[1].message == "직전 학기 평점 2.6은 기준(3.0 이상)을 충족하지 못해요."


def test_message_for_empty_list_value():
    res = run([cond("special_status", "in", ["차상위"], type="preferred")], special_status=[])
    assert res.reasons[0].message == "특수 자격 해당 없음은 우대 조건(차상위 중 하나)에 해당하지 않아요."


@pytest.mark.parametrize("value, result", [(3.8, "met"), (3.6, "unmet"), (None, "missing")])
def test_gpa_on_4_3_scale_uses_its_own_field(value, result):
    """4.3 만점 조건은 gpa_total_43으로 판정하고, 4.5 만점 값(gpa_total)을 쓰지 않는다."""
    res = run([cond("gpa_total_43", ">=", 3.8)], gpa_total=4.0, gpa_total_43=value)
    assert results(res) == [result]


def test_ex_2026_026_gpa_is_judged_on_4_3_scale():
    def gpa_result(student_id: str) -> str:
        body = client.get("/judge", params={"student_id": student_id, "scholarship_id": "EX-2026-026"}).json()
        gpa = [r for r in body["reasons"] if r["field"] == "gpa_total_43"]
        assert len(gpa) == 1
        return gpa[0]["result"]

    assert gpa_result("VS-0004") == "unmet"  # 전체 평점 3.15/4.3 < 3.8
    assert gpa_result("VS-0001") == "met"  # 눈송이 3.82/4.3 (4.5 만점 4.0)


def test_a_notice_without_deciding_conditions_asks_for_a_check_instead_of_saying_eligible():
    """조건을 읽지 못했거나 우대 조건뿐인 공고가 모든 학생에게 "지원 가능"으로 나오면 안 된다."""
    for conditions in ([], [manual("서류 심사 우대", type="preferred")]):
        result = run(conditions)
        assert result.status == "needs_check" and result.label == "확인 전"
        assert result.summary.to_check == 1 and result.summary.auto_cleared is False
        assert "자격 조건을 확인하지 못했어요" in result.check_items[0]


def test_a_notice_with_a_real_condition_is_unchanged():
    assert run([cond("gpa_prev", ">=", 3.0)], gpa_prev=3.5).status == "eligible"


def test_a_condition_lowered_by_an_exception_is_not_reported_as_auto_cleared():
    """기준을 못 채웠지만 예외 조항 때문에 확인 필요가 된 조건은 "자동 판정 조건 모두 충족"이 아니다."""
    result = run([cond("gpa_prev", ">=", 3.0), cond("gpa_prev", ">=", 4.0, exception="휴학생은 예외")], gpa_prev=3.5)
    assert result.status == "needs_check"
    assert result.summary.to_check == 1 and result.summary.auto_cleared is False
    plain = run([cond("gpa_prev", ">=", 3.0), manual("추천서 제출")], gpa_prev=3.5)
    assert plain.summary.auto_cleared is True  # 사람 확인 조건만 남은 경우는 그대로
