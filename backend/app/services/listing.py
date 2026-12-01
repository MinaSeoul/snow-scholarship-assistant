"""맞춤 리스트: 학생 1명 × 전체 장학금 판정 + 정렬 (AI 호출 없음)

정렬: 지원 가능 → 확인 필요 → 미충족, 같은 상태 안에서는 마감 임박순.
확인 필요 안에서는 자동 판정 조건을 모두 충족한 공고(summary.auto_cleared)가 먼저,
그다음 확인할 항목(사람 확인 + 정보 부족 필수·제외 조건) 수가 적은 순, 같으면 마감 임박순.
마감이 지난 공고는 상태 안에서 맨 뒤, 마감일 정보가 없는 공고는 마감일 있는 공고 뒤.

담당: ① 백엔드·판정
"""
from datetime import date, datetime
from typing import Any, get_args

from app.judge_models import DdayInfo, ListItem, ListResponse
from app.models import JudgeStatus, Scholarship
from app.services.dates import Dday, dday_pair, now_kst
from app.services.judge import judge
from app.services.verification import read_verifications

_STATUS_ORDER = {"eligible": 0, "needs_check": 1, "ineligible": 2}


def _iso(value: datetime | None) -> str | None:
    """공고의 마감 시각(+09:00 포함)을 문자열로. dates.dday가 시각까지 해석한다."""
    return value.isoformat() if value else None


def to_dday_info(d: Dday | None) -> DdayInfo | None:
    if d is None:
        return None
    return DdayInfo(deadline=d.deadline, days_left=d.days_left, closed=d.closed, label=d.label)


def build_list(
    student: Any,
    student_id: str,
    scholarships: list[Scholarship],
    *,
    now: datetime | None = None,
    status: JudgeStatus | None = None,
    warnings: list[str] | None = None,
) -> ListResponse:
    now = now or now_kst()
    rows: list[tuple[tuple, ListItem]] = []
    counts = {s: 0 for s in get_args(JudgeStatus)}
    verified = read_verifications(scholarships)  # 마지막 확인 시각·변경 시각 (DB를 한 번만 읽는다)
    for sch in scholarships:
        result = judge(student, sch, student_id=student_id)
        counts[result.status] += 1
        pair = dday_pair(_iso(sch.deadlines.school), _iso(sch.deadlines.foundation), now)
        given = [d for d in (pair.school, pair.foundation) if d]
        open_ = sorted((d for d in given if not d.closed), key=lambda d: d.deadline_date)
        closed = bool(given) and not open_
        main_label = open_[0].label if open_ else ("마감" if closed else None)
        key = (
            _STATUS_ORDER[result.status],
            closed,
            not result.summary.auto_cleared if result.status == "needs_check" else False,
            result.summary.to_check if result.status == "needs_check" else 0,
            not given,
            open_[0].deadline_date if open_ else date.max,  # 남은 마감 중 가장 빠른 날
            sch.id,
        )
        item = ListItem(
            scholarship_id=sch.id,
            name=sch.name,
            source=sch.source,
            category=sch.category,
            amount=sch.amount,
            quota=sch.quota,
            rolling=sch.rolling,
            deadline_school=pair.school.deadline if pair.school else None,
            deadline_foundation=pair.foundation.deadline if pair.foundation else None,
            dday_school=to_dday_info(pair.school),
            dday_foundation=to_dday_info(pair.foundation),
            dday=main_label,
            closed=closed,
            status=result.status,
            label=result.label,
            summary=result.summary,
            missing_fields=result.missing_fields,
            check_items=result.check_items,
            last_verified_at=verified[sch.id][0],
            changed_at=verified[sch.id][1],
        )
        rows.append((key, item))
    rows.sort(key=lambda r: r[0])
    items = [item for _, item in rows if status is None or item.status == status]
    return ListResponse(student_id=student_id, counts=counts, items=items, warnings=warnings or [])
