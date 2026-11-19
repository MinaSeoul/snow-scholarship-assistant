"""3상태 판정: 지원 가능(확인된 조건 기준) / 확인 필요 / 미충족

판정은 코드가 한다(AI 호출 없음). 같은 입력이면 항상 같은 결과.
v0 지원 조건: 학적, 학년, 직전 학기·전체 평점, 직전 학기 이수 학점.

담당: ① 백엔드·판정
"""
from dataclasses import dataclass
from typing import Any, Callable

from app.judge_models import (
    STATUS_LABELS,
    ConditionJudgment,
    Evidence,
    JudgeResponse,
    JudgeSummary,
    aggregate_status,
)


@dataclass(frozen=True)
class Rule:
    field: str  # 학생 필드명
    label: str
    operator: str
    check: Callable[[Any, Any], bool]
    fmt: Callable[[Any], str] = str


def _gpa(v: Any) -> str:
    return f"{v:g}"


RULES: dict[str, Rule] = {
    "enrollment_status": Rule("enrollment_status", "학적", "eq", lambda a, r: a == r),
    "grade_year_in": Rule("grade_year", "학년", "in", lambda a, r: a in r, lambda v: f"{v}학년"),
    "gpa_prev_min": Rule("gpa_prev", "직전 학기 평점", "gte", lambda a, r: a >= r, _gpa),
    "gpa_total_min": Rule("gpa_total", "전체 평점", "gte", lambda a, r: a >= r, _gpa),
    "prev_semester_credits_min": Rule(
        "prev_semester_credits", "직전 학기 이수 학점", "gte", lambda a, r: a >= r, lambda v: f"{v}학점"
    ),
}


def _reason(rule: Rule, result: str, actual: Any, required: Any) -> str:
    if result == "unknown":
        return f"{rule.label} 정보가 없어요."
    req = "/".join(rule.fmt(x) for x in required) if rule.operator == "in" else rule.fmt(required)
    act = rule.fmt(actual)
    met = result == "met"
    if rule.operator == "eq":
        return f"{rule.label}이(가) {act}이에요." if met else f"{rule.label}이(가) {act}이라 기준({req})과 달라요."
    if rule.operator == "in":
        return f"{act}은(는) 대상({req})에 포함돼요." if met else f"{act}은(는) 대상({req})이 아니에요."
    return f"{act}로 기준({req}) 이상이에요." if met else f"{act}로 기준({req})에 못 미쳐요."


def judge(
    student: Any,
    conditions: dict[str, Any],
    evidence: dict[str, Any] | None = None,
    *,
    student_id: str,
    scholarship_id: str,
    scholarship_name: str | None = None,
) -> JudgeResponse:
    evidence = evidence or {}
    items: list[ConditionJudgment] = []
    missing: list[str] = []
    for key, required in conditions.items():
        ev = Evidence(**evidence[key]) if key in evidence else None
        rule = RULES.get(key)
        if rule is None:  # v0 미지원 조건은 통과시키지 않고 확인 필요로 둔다
            items.append(
                ConditionJudgment(
                    field=key, label=key, operator="eq", required=required, actual=None,
                    result="unknown", reason="아직 자동 판정을 지원하지 않는 조건이에요.", evidence=ev,
                )
            )
            continue
        actual = getattr(student, rule.field, None)
        if actual is None:
            result = "unknown"
            if rule.field not in missing:
                missing.append(rule.field)
        else:
            result = "met" if rule.check(actual, required) else "unmet"
        items.append(
            ConditionJudgment(
                field=rule.field, label=rule.label, operator=rule.operator, required=required,
                actual=actual, result=result, reason=_reason(rule, result, actual, required), evidence=ev,
            )
        )

    results = [i.result for i in items]
    status = aggregate_status(results)
    return JudgeResponse(
        student_id=student_id,
        scholarship_id=scholarship_id,
        scholarship_name=scholarship_name,
        status=status,
        label=STATUS_LABELS[status],
        summary=JudgeSummary(
            met=results.count("met"), unmet=results.count("unmet"),
            unknown=results.count("unknown"), total=len(results),
        ),
        conditions=items,
        missing_fields=missing,
    )
