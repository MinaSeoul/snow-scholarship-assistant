"""D-day, 영업일 역산 (한국 시간 기준)

- 마감일이 날짜만 있으면 그날 23:59:59까지 유효, 시각이 있으면 그 시각까지 유효하다.
- 교내 마감과 재단 마감은 따로 계산한다(둘 중 하나만 있어도 된다).
- 영업일 = 평일 중 한국 공휴일(대체공휴일 포함)이 아닌 날.

담당: ① 백엔드·판정
"""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache

import holidays

KST = timezone(timedelta(hours=9))


def now_kst() -> datetime:
    return datetime.now(KST)


@dataclass(frozen=True)
class Dday:
    deadline: str      # 원본 표기 (YYYY-MM-DD 또는 YYYY-MM-DDTHH:MM)
    deadline_date: date
    days_left: int     # 마감일 - 오늘 (달력 기준). 지났으면 음수
    closed: bool       # 마감 시각이 지났으면 True
    label: str         # D-3 / D-DAY / 마감


@dataclass(frozen=True)
class DdayPair:
    school: Dday | None
    foundation: Dday | None


def parse_deadline(value: str | date | datetime) -> tuple[date, datetime]:
    """(마감일, 마감 시각 KST). 날짜만 주면 그날 끝(23:59:59.999999)."""
    if isinstance(value, datetime):
        end = value if value.tzinfo else value.replace(tzinfo=KST)
        end = end.astimezone(KST)
        return end.date(), end
    if isinstance(value, date):
        return value, datetime.combine(value, time.max, tzinfo=KST)
    text = value.strip()
    if len(text) <= 10:
        d = date.fromisoformat(text)
        return d, datetime.combine(d, time.max, tzinfo=KST)
    end = datetime.fromisoformat(text)
    end = end if end.tzinfo else end.replace(tzinfo=KST)
    end = end.astimezone(KST)
    return end.date(), end


def deadline_text(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.astimezone(KST).date().isoformat() if value.second else value.isoformat()


def is_past_deadline(end: datetime, now: datetime) -> bool:
    """마감 시각이 지났는가. 분 단위로 적힌 마감("23:59")은 그 분이 끝날 때까지(23:59:59) 유효하다."""
    if end.second == 0 and end.microsecond == 0:
        end = end + timedelta(minutes=1) - timedelta(microseconds=1)
    return now > end


def dday(deadline: str | date | datetime | None, now: datetime | None = None) -> Dday | None:
    """마감 정보가 없거나 형식이 틀리면 None."""
    if not deadline:
        return None
    try:
        d, end = parse_deadline(deadline)
    except (TypeError, ValueError):
        return None
    now = (now or now_kst()).astimezone(KST)
    days_left = (d - now.date()).days
    closed = is_past_deadline(end, now)
    if closed:
        label = "마감"
    elif days_left == 0:
        label = "D-DAY"
    else:
        label = f"D-{days_left}"
    raw = deadline if isinstance(deadline, str) else d.isoformat()
    return Dday(deadline=raw, deadline_date=d, days_left=days_left, closed=closed, label=label)


def dday_pair(
    deadline_school: str | date | datetime | None,
    deadline_foundation: str | date | datetime | None,
    now: datetime | None = None,
) -> DdayPair:
    now = now or now_kst()
    return DdayPair(school=dday(deadline_school, now), foundation=dday(deadline_foundation, now))


@lru_cache(maxsize=None)
def _kr_holidays(year: int) -> holidays.HolidayBase:
    return holidays.KR(years=year)


def is_business_day(d: date) -> bool:
    return d.weekday() < 5 and d not in _kr_holidays(d.year)


def business_days_before(deadline: date, lead_days: int) -> date:
    """마감일에서 영업일 lead_days일 전 날짜 (마감일 자체는 세지 않는다).

    lead_days=0이면 마감일 그대로. 서류 발급 소요 영업일만큼 거슬러 올라가
    "늦어도 이날까지는 준비를 시작해야 한다"는 날을 구할 때 쓴다.
    """
    if lead_days < 0:
        raise ValueError("lead_days must be >= 0")
    current = deadline
    remaining = lead_days
    while remaining > 0:
        current -= timedelta(days=1)
        if is_business_day(current):
            remaining -= 1
    return current
