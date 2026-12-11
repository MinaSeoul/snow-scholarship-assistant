"""맞춤 리스트: 학생 1명 × 전체 장학금 판정 + 정렬 (AI 호출 없음)

정렬: 지원 가능 → 확인 전 → 지원 불가, 같은 상태 안에서는 마감 임박순.
확인 전 안에서는 자동 판정 조건을 모두 충족한 공고(summary.auto_cleared)가 먼저,
그다음 확인할 항목(사람 확인 + 정보 부족 필수·제외 조건) 수가 적은 순, 같으면 마감 임박순.
마감이 지난 공고는 상태 안에서 맨 뒤, 마감일 정보가 없는 공고는 마감일 있는 공고 뒤.

목록 화면용 필터·페이지(filter_and_page): build_list 결과를 검색어(공고명·기관명)·교내·교외·유형·마감 제외·상태로 거르고,
마감 임박순이면 다시 정렬한 뒤 page·size로 자른다. 판정과 정렬은 전체 공고로 먼저 하고 자르므로
페이지가 달라도 순서가 이어진다. page를 주지 않으면 전체를 그대로 보낸다 (알림·스크랩·준비 화면은 전체가 필요).

담당: ① 백엔드·판정 / 목록 필터·페이지: B 학생 목록
"""
import math
from collections.abc import Iterable, Mapping
from datetime import date, datetime
from typing import Any, get_args

from app.judge_models import DdayInfo, ListItem, ListResponse, ListSort
from app.models import Category, JudgeStatus, Scholarship
from app.services.dates import Dday, KST, dday_pair, deadline_text, now_kst
from app.services.condition_checks import read_all as read_condition_checks
from app.services.judge import judge
from app.services.verification import read_verifications

_STATUS_ORDER = {"eligible": 0, "needs_check": 1, "ineligible": 2}


def _iso(value: datetime | None) -> str | None:
    """공고의 마감 시각(+09:00 포함)을 문자열로. dates.dday가 시각까지 해석한다."""
    return deadline_text(value)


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
    checks = read_condition_checks(student_id)  # 학생이 직접 확인한 조건 (DB를 한 번만 읽는다)
    for sch in scholarships:
        result = judge(student, sch, student_id=student_id, checks=checks.get(sch.id))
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


# 유형 필터 버튼 순서 (프론트 CATEGORIES와 같음)
_CATEGORY_ORDER: tuple[str, ...] = get_args(Category)


def _deadline_moment(raw: str) -> datetime:
    """원본 표기 → 비교용 시각. 날짜만 있으면 그날 끝으로 본다 (프론트 deadlineTime과 같음)."""
    if len(raw) == 10:
        return datetime.fromisoformat(f"{raw}T23:59:59.999").replace(tzinfo=KST)
    moment = datetime.fromisoformat(raw)
    return moment if moment.tzinfo else moment.replace(tzinfo=KST)


def _deadline_rank(item: ListItem) -> tuple[int, datetime]:
    """마감 임박순 키: 남은 마감 → 상시·마감일 없음 → 마감 지남 (프론트 deadlineRank와 같음)."""
    if item.closed:
        return (2, datetime.max.replace(tzinfo=KST))
    open_ = [d for d in (item.dday_school, item.dday_foundation) if d and not d.closed]
    if item.rolling or not open_:
        return (1, datetime.max.replace(tzinfo=KST))
    return (0, min(_deadline_moment(d.deadline) for d in open_))


# ---------- 검색 (학생 목록·관리자 대기열 공통) ----------
# 공고명이나 주관 기관명에 검색어가 들어 있으면(부분 일치) 보여 준다.
# 비교할 때만 아래처럼 맞춘다 (공고 데이터와 화면 표시는 그대로).
# - 띄어쓰기·대소문자 무시: "숙명 장학" = "숙명장학"
# - "(재)"는 "재단"으로 본다: "재단"으로 검색해도 "(재)인제군장학회"가 걸린다
# - 교내 공고의 기관명은 부서(예: 학생지원센터)라서 학교 이름으로도 찾는다

SCHOOL_NAME = "숙명여자대학교"
_FOUNDATION_ABBREVIATIONS = ("(재)", "（재）")


def _fold(text: str) -> str:
    for abbreviation in _FOUNDATION_ABBREVIATIONS:
        text = text.replace(abbreviation, "재단")
    return "".join(text.split()).casefold()


def normalize_query(q: str | None) -> str | None:
    """검색어 비교용으로 맞춘다 (위 규칙). 비면 None."""
    return _fold(q or "") or None


def matches_text(text: str | None, folded_query: str | None) -> bool:
    """부분 일치 (normalize_query를 거친 검색어). 검색어가 없으면 항상 True."""
    return folded_query is None or (text is not None and folded_query in _fold(text))


def organization_names(source: str, organization: str | None) -> list[str]:
    """기관명으로 찾을 이름들. 교내 공고는 학교 이름도 더한다."""
    names = [organization] if organization else []
    return names + [SCHOOL_NAME] if source == "internal" else names


def organization_index(scholarships: Iterable[Scholarship]) -> dict[str, list[str]]:
    """공고 id → 기관명으로 찾을 이름들 (filter_and_page·관리자 대기열 검색용)."""
    return {s.id: organization_names(s.source, s.organization) for s in scholarships}


def matches_scholarship(folded_query: str | None, name: str, organizations: Iterable[str] = ()) -> bool:
    """공고명 또는 기관명에 검색어가 들어 있는가."""
    return matches_text(name, folded_query) or any(matches_text(org, folded_query) for org in organizations)


def filter_and_page(
    listing: ListResponse,
    *,
    q: str | None = None,
    organizations: Mapping[str, list[str]] | None = None,
    status: JudgeStatus | None = None,
    source: str | None = None,
    category: str | None = None,
    exclude_closed: bool = False,
    period: str | None = None,
    sort: ListSort = "recommended",
    page: int | None = None,
    size: int = 10,
) -> ListResponse:
    """build_list 결과(전체, 추천순)를 목록 화면 조건으로 거르고 자른다.

    - q: 공고명 또는 기관명 부분 일치 (위 검색 규칙). 다른 필터와 함께 적용한다
    - organizations: 공고 id → 기관명으로 찾을 이름들 (organization_index). 없으면 공고명만 찾는다
    - filtered_counts: 상태를 뺀 나머지 필터(검색어 포함)를 적용한 상태별 개수 (상태 탭 숫자)
    - total: 상태까지 적용한 개수. page가 total_pages보다 크면 마지막 페이지를 보낸다
    """
    folded = normalize_query(q)
    base = [
        item for item in listing.items
        if matches_scholarship(folded, item.name, (organizations or {}).get(item.scholarship_id, ()))
        and (source is None or item.source == source)
        and (category is None or item.category == category)
        and (not exclude_closed or not item.closed)
        and (period is None or item.closed == (period == "closed"))
    ]
    filtered_counts = {s: 0 for s in get_args(JudgeStatus)}
    for item in base:
        filtered_counts[item.status] += 1
    items = [item for item in base if status is None or item.status == status]
    if sort == "deadline":
        items = sorted(items, key=_deadline_rank)  # 같은 마감이면 추천순 유지 (안정 정렬)
    present = {item.category for item in listing.items}
    total = len(items)
    update: dict[str, Any] = {
        "filtered_counts": filtered_counts,
        "categories": [c for c in _CATEGORY_ORDER if c in present],
        "total": total,
        "items": items,
    }
    if page is not None:
        total_pages = max(1, math.ceil(total / size))
        page = min(page, total_pages)
        start = (page - 1) * size
        update |= {"items": items[start:start + size], "page": page, "size": size, "total_pages": total_pages}
    return listing.model_copy(update=update)
