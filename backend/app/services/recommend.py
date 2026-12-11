"""맞춤 목록 위 추천: 판정 결과로 학생에게 잘 맞는 공고를 고른다 (코드 판정, AI 호출 없음)

고르는 조건 (모두 만족해야 후보):
- 마감이 지나지 않았고, 미충족이 아니다.
- 학생 프로필로 판정한 필수·제외 조건이 하나 이상 있고 모두 충족했다 (summary.auto_cleared).
- 지역(고향·거주지) 조건을 사람이 확인해야 하는 공고가 아니다. 이런 공고는 다른 지역 거주자를 받는 경우가 많아서 맞는다고 말할 수 없다.

순서: 학생 개인 조건(소득·특수 자격·학점·학년 등)이 공고의 필수·우대 조건과 맞은 개수가 많은 것 → 확인할 항목이 적은 것
→ 마감이 가까운 것. 학제·학적처럼 누구나 맞는 공통 조건만 맞은 공고는 개인 조건이 맞은 공고 뒤에 둔다.
지원 가능 판정이 하나도 없는 학생도 많아서 (사람 확인 조건이 거의 모든 공고에 있다), 추천은 "지원 가능"이라는 말이 아니라
"자동으로 확인된 조건이 맞고 직접 확인할 것이 적다"는 뜻이다.

담당: ① 백엔드·판정
"""
from datetime import datetime
from typing import Any

from app.judge_models import RecommendedItem, RecommendedResponse
from app.models import ConditionReason, Scholarship
from app.services.judge import judge
from app.services.listing import build_list

# 학생마다 값이 다른 조건 (이게 맞으면 "나에게 맞는 공고"의 근거가 된다)
PERSONAL_FIELDS = frozenset({
    "special_status", "income_bracket", "gpa_prev", "gpa_total", "gpa_prev_43", "gpa_total_43", "activities", "volunteer_hours",
    "college", "department", "majors", "academic_fields", "current_year", "employed", "housing_type",
    "hometown_region", "residence_region",
})
REGION_FIELDS = frozenset({"hometown_region", "residence_region"})
MAX_REASONS = 3
MAX_TO_CHECK = 3
FAR = 10**6


def _met(reasons: list[ConditionReason], *, personal: bool) -> list[ConditionReason]:
    """충족한 필수·우대 조건 (같은 항목 이름은 한 번만)."""
    out, seen = [], set()
    for r in reasons:
        if r.type not in ("required", "preferred") or r.result != "met" or r.waived:
            continue
        if (r.field in PERSONAL_FIELDS) != personal or (r.field, r.label) in seen:
            continue
        seen.add((r.field, r.label))
        out.append(r)
    return out


def _region_open(reasons: list[ConditionReason]) -> bool:
    return any(
        r.field in REGION_FIELDS and r.type != "exclude" and r.result in ("manual", "missing") and not r.waived
        for r in reasons
    )


def rank_key(personal_matches: int, to_check: int, days_left: int | None, scholarship_id: str) -> tuple:
    """작을수록 먼저. 개인 조건이 맞은 개수가 가장 중요하고, 그다음 확인할 항목 수, 남은 일수 순."""
    return (-personal_matches, to_check, FAR if days_left is None else days_left, scholarship_id)


def recommend(
    student: Any,
    student_id: str,
    scholarships: list[Scholarship],
    *,
    limit: int = 3,
    now: datetime | None = None,
) -> RecommendedResponse:
    by_id = {s.id: s for s in scholarships}
    ranked: list[tuple[tuple, RecommendedItem]] = []
    for item in build_list(student, student_id, scholarships, now=now).items:
        if item.closed or item.status == "ineligible" or not item.summary.auto_cleared:
            continue
        result = judge(student, by_id[item.scholarship_id], student_id=student_id)
        if _region_open(result.reasons):
            continue
        personal = _met(result.reasons, personal=True)
        shown = personal or _met(result.reasons, personal=False)
        days = [d.days_left for d in (item.dday_school, item.dday_foundation) if d and not d.closed]
        key = rank_key(len(personal), item.summary.to_check, min(days) if days else None, item.scholarship_id)
        ranked.append((key, RecommendedItem(
            scholarship_id=item.scholarship_id, name=item.name, source=item.source, category=item.category,
            amount=item.amount, dday=item.dday, status=item.status, label=item.label,
            matched=[r.message for r in shown[:MAX_REASONS]],
            to_check=item.check_items[:MAX_TO_CHECK],
            personal_match=bool(personal),
        )))
    ranked.sort(key=lambda row: row[0])
    return RecommendedResponse(student_id=student_id, items=[item for _, item in ranked[:limit]])
