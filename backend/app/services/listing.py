"""맞춤 리스트: 학생 1명 × 전체 장학금 판정 + 정렬 (AI 호출 없음)

정렬: 지원 가능 → 확인 필요 → 미충족, 같은 상태 안에서는 마감 임박순.
마감이 지난 공고는 상태 안에서 맨 뒤, 마감일 정보가 없는 공고는 마감일 있는 공고 뒤.

담당: ① 백엔드·판정
"""
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.judge_models import JudgeStatus, ListItem, ListResponse
from app.services.judge import judge

KST = timezone(timedelta(hours=9))
_STATUS_ORDER = {JudgeStatus.ELIGIBLE: 0, JudgeStatus.NEEDS_CHECK: 1, JudgeStatus.INELIGIBLE: 2}


def today_kst() -> date:
    return datetime.now(KST).date()


def _parse(value: Any) -> date | None:
    try:
        return date.fromisoformat(value) if value else None
    except (TypeError, ValueError):
        return None


def build_list(
    student: Any,
    student_id: str,
    scholarships: list[tuple[str, dict[str, Any]]],
    *,
    today: date | None = None,
    status: JudgeStatus | None = None,
) -> ListResponse:
    today = today or today_kst()
    rows: list[tuple[tuple, ListItem]] = []
    counts = {s: 0 for s in JudgeStatus}
    for source, sch in scholarships:
        result = judge(
            student, sch["conditions"], sch.get("evidence"),
            student_id=student_id, scholarship_id=sch["id"],
        )
        counts[result.status] += 1
        school = _parse(sch.get("deadline_school"))
        foundation = _parse(sch.get("deadline_foundation"))
        deadlines = [d for d in (school, foundation) if d]
        closed = bool(deadlines) and max(deadlines) < today
        open_deadlines = [d for d in deadlines if d >= today]
        key = (
            _STATUS_ORDER[result.status],
            closed,
            not deadlines,
            min(open_deadlines) if open_deadlines else date.max,  # 열린 마감 중 가장 빠른 날
            sch["id"],
        )
        item = ListItem(
            scholarship_id=sch["id"],
            name=sch.get("name", sch["id"]),
            source=source,  # type: ignore[arg-type]
            deadline_school=school.isoformat() if school else None,
            deadline_foundation=foundation.isoformat() if foundation else None,
            closed=closed,
            status=result.status,
            label=result.label,
            summary=result.summary,
            missing_fields=result.missing_fields,
        )
        rows.append((key, item))
    rows.sort(key=lambda r: r[0])
    items = [item for _, item in rows if status is None or item.status == status]
    return ListResponse(student_id=student_id, counts=counts, items=items)
