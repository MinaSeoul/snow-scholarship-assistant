"""3상태 판정: 지원 가능(확인된 조건 기준) / 확인 필요 / 미충족

판정은 코드가 한다(AI 호출 없음). 같은 입력이면 항상 같은 결과.
v0 지원 조건: 학적, 학년, 직전 학기·전체 평점, 직전 학기 이수 학점.

조건별 결과(result)
- met: 충족 / unmet: 미충족 / missing: 학생 정보 부족
- manual: 사람이 판단해야 하거나, 코드가 아직 계산하지 못하는 조건

최종 상태: 필수·제외 조건 중 unmet이 있으면 미충족 → 아니면 missing·manual이 있으면
확인 필요 → 아니면 지원 가능. 우대 조건(preferred)은 상태에 영향을 주지 않는다.

담당: ① 백엔드·판정
"""
from dataclasses import dataclass
from typing import Any, Callable

from app.models import ConditionReason, JudgeEvidence, JudgeResult, JudgeStatus, JudgeSummary

STATUS_LABELS: dict[str, str] = {
    "eligible": "지원 가능",
    "needs_check": "확인 필요",
    "ineligible": "미충족",
}


@dataclass(frozen=True)
class Rule:
    field: str  # 학생 필드명
    label: str
    operator: str  # eq / gte / in (응답의 operator로 내려감)
    check: Callable[[Any, Any], bool]
    fmt: Callable[[Any], str] = str
    multi: bool = False  # 기준값이 목록인지


def _gpa(v: Any) -> str:
    return f"{v:g}"


RULES: dict[str, Rule] = {
    "enrollment_status": Rule("enrollment_status", "학적", "eq", lambda a, r: a == r),
    "grade_year_in": Rule("grade_year", "학년", "in", lambda a, r: a in r, lambda v: f"{v}학년", multi=True),
    "gpa_prev_min": Rule("gpa_prev", "직전 학기 평점", "gte", lambda a, r: a >= r, _gpa),
    "gpa_total_min": Rule("gpa_total", "전체 평점", "gte", lambda a, r: a >= r, _gpa),
    "prev_semester_credits_min": Rule(
        "prev_semester_credits", "직전 학기 이수 학점", "gte", lambda a, r: a >= r, lambda v: f"{v}학점"
    ),
}


def _message(rule: Rule, result: str, actual: Any, required: Any) -> str:
    if result == "missing":
        return f"{rule.label} 정보가 없어요."
    req = "/".join(rule.fmt(x) for x in required) if rule.multi else rule.fmt(required)
    act = rule.fmt(actual)
    met = result == "met"
    if rule.field == "enrollment_status":
        return f"{rule.label}이(가) {act}이에요." if met else f"{rule.label}이(가) {act}이라 기준({req})과 달라요."
    if rule.multi:
        return f"{act}은(는) 대상({req})에 포함돼요." if met else f"{act}은(는) 대상({req})이 아니에요."
    return f"{act}로 기준({req}) 이상이에요." if met else f"{act}로 기준({req})에 못 미쳐요."


def aggregate_status(reasons: list[ConditionReason]) -> JudgeStatus:
    counted = [r for r in reasons if r.type != "preferred"]
    if any(r.result == "unmet" for r in counted):
        return "ineligible"
    if any(r.result in ("missing", "manual") for r in counted):
        return "needs_check"
    return "eligible"


def judge(
    student: Any,
    conditions: dict[str, Any],
    evidence: dict[str, Any] | None = None,
    *,
    student_id: str,
    scholarship_id: str,
    scholarship_name: str | None = None,
) -> JudgeResult:
    evidence = evidence or {}
    reasons: list[ConditionReason] = []
    missing: list[str] = []
    for key, required in conditions.items():
        raw = evidence.get(key)
        ev = JudgeEvidence(**raw) if raw else None
        rule = RULES.get(key)
        if rule is None:  # 아직 계산하지 못하는 조건은 통과시키지 않고 사람 판단으로 둔다 (field에는 조건 키)
            reasons.append(
                ConditionReason(
                    field=key, type="required", result="manual", label=key, required=required,
                    message="아직 자동 판정을 지원하지 않는 조건이에요. 공고 원문을 직접 확인해 주세요.",
                    evidence=ev,
                )
            )
            continue
        actual = getattr(student, rule.field, None)
        if actual is None:
            result = "missing"
            if rule.field not in missing:
                missing.append(rule.field)
        else:
            result = "met" if rule.check(actual, required) else "unmet"
        reasons.append(
            ConditionReason(
                field=rule.field, type="required", result=result, label=rule.label,
                operator=rule.operator, required=required, actual=actual,
                message=_message(rule, result, actual, required), evidence=ev,
            )
        )

    status = aggregate_status(reasons)
    results = [r.result for r in reasons]
    return JudgeResult(
        student_id=student_id,
        scholarship_id=scholarship_id,
        scholarship_name=scholarship_name,
        status=status,
        label=STATUS_LABELS[status],
        summary=JudgeSummary(
            met=results.count("met"), unmet=results.count("unmet"),
            missing=results.count("missing"), manual=results.count("manual"), total=len(results),
        ),
        reasons=reasons,
        missing_fields=missing,
    )
