import pytest

from scholarship_factory import cond, make, manual, student

from app.services.judge import judge


def evaluate(conditions, **student_values):
    return judge(
        student(**student_values),
        make(conditions, sid="RULE-VALIDATION"),
        student_id="VS-0001",
    )


@pytest.mark.parametrize(
    ("case", "conditions", "student_values", "expected_status", "expected_results"),
    [
        (
            "필수 조건 충족",
            [cond("gpa_prev", ">=", 3.5)],
            {"gpa_prev": 3.5},
            "eligible",
            ["met"],
        ),
        (
            "필수 조건 미충족",
            [cond("gpa_prev", ">=", 3.5)],
            {"gpa_prev": 3.49},
            "ineligible",
            ["unmet"],
        ),
        (
            "학생 정보 부족",
            [cond("gpa_prev", ">=", 3.5)],
            {"gpa_prev": None},
            "needs_check",
            ["missing"],
        ),
        (
            "제외 조건 비해당",
            [cond("enrollment_status", "in", ["휴학"], type="exclude")],
            {"enrollment_status": "재학"},
            "eligible",
            ["met"],
        ),
        (
            "제외 조건 해당",
            [cond("enrollment_status", "in", ["휴학"], type="exclude")],
            {"enrollment_status": "휴학"},
            "ineligible",
            ["unmet"],
        ),
        (
            "직접 확인 조건",
            [manual("가정형편 확인")],
            {},
            "needs_check",
            ["manual"],
        ),
        (
            "미충족 우선",
            [cond("gpa_prev", ">=", 3.5), manual("면담 확인")],
            {"gpa_prev": 2.0},
            "ineligible",
            ["unmet", "manual"],
        ),
        (
            "우대 조건은 최종 상태에 영향 없음",
            [
                cond("enrollment_status", "==", "재학"),
                cond("volunteer_hours", ">=", 100, type="preferred"),
            ],
            {"enrollment_status": "재학", "volunteer_hours": 10},
            "eligible",
            ["met", "unmet"],
        ),
        (
            "예외 조항은 직접 확인",
            [cond("prev_semester_credits", ">=", 12, exception="신입생은 첫 학기 미적용")],
            {"prev_semester_credits": 9},
            "needs_check",
            ["manual"],
        ),
        (
            "목록 조건 중 하나 충족",
            [cond("special_status", "in", ["기초생활수급", "차상위"])],
            {"special_status": ["다자녀", "차상위"]},
            "eligible",
            ["met"],
        ),
    ],
    ids=lambda value: value if isinstance(value, str) else None,
)
def test_core_judgement_rules(case, conditions, student_values, expected_status, expected_results):
    result = evaluate(conditions, **student_values)

    assert result.status == expected_status, case
    assert [reason.result for reason in result.reasons] == expected_results, case

