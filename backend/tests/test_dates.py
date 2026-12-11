"""날짜 테스트: 마감 당일, 시각 경과, 공휴일 낀 기간

담당: ① 백엔드·판정
"""
from datetime import date, datetime, timezone

import pytest

from app.services.dates import KST, business_days_before, dday, dday_pair, is_business_day


def kst(y, m, d, hh=0, mm=0):
    return datetime(y, m, d, hh, mm, tzinfo=KST)


NOW = kst(2026, 11, 19, 10, 0)


def test_future_deadline_counts_calendar_days():
    r = dday("2026-11-22", NOW)
    assert (r.days_left, r.label, r.closed) == (3, "D-3", False)


def test_deadline_day_is_dday_until_end_of_day():
    assert dday("2026-11-19", kst(2026, 11, 19, 0, 0)).label == "D-DAY"
    r = dday("2026-11-19", kst(2026, 11, 19, 23, 59))
    assert (r.label, r.closed) == ("D-DAY", False)


def test_day_after_deadline_is_closed():
    r = dday("2026-11-19", kst(2026, 11, 20, 0, 0))
    assert (r.label, r.closed, r.days_left) == ("마감", True, -1)


def test_deadline_with_time_closes_at_that_time():
    assert dday("2026-11-19T17:00", kst(2026, 11, 19, 16, 59)).closed is False
    r = dday("2026-11-19T17:00", kst(2026, 11, 19, 17, 1))
    assert (r.closed, r.label) == (True, "마감")


def test_utc_now_is_converted_to_kst():
    # UTC 15:30 = KST 다음 날 00:30
    now_utc = datetime(2026, 11, 19, 15, 30, tzinfo=timezone.utc)
    r = dday("2026-11-19", now_utc)
    assert r.closed is True


def test_missing_or_invalid_deadline_is_none():
    assert dday(None, NOW) is None
    assert dday("", NOW) is None
    assert dday("내일까지", NOW) is None


def test_school_and_foundation_are_independent():
    pair = dday_pair("2026-11-20", "2026-12-01", NOW)
    assert (pair.school.label, pair.foundation.label) == ("D-1", "D-12")
    only_school = dday_pair("2026-11-20", None, NOW)
    assert only_school.foundation is None
    closed_school = dday_pair("2026-11-01", "2026-12-01", NOW)
    assert closed_school.school.closed and not closed_school.foundation.closed


def test_business_day_basics():
    assert is_business_day(date(2026, 11, 20)) is True   # 금
    assert is_business_day(date(2026, 11, 21)) is False  # 토
    assert is_business_day(date(2026, 5, 5)) is False    # 어린이날


def test_business_days_before_skips_weekend():
    # 월요일 마감 1영업일 전 = 직전 금요일
    assert business_days_before(date(2026, 11, 23), 1) == date(2026, 11, 20)
    assert business_days_before(date(2026, 11, 23), 0) == date(2026, 11, 23)


def test_business_days_before_skips_holiday():
    # 어린이날(화) 다음 날 마감 1영업일 전 = 월
    assert business_days_before(date(2026, 5, 6), 1) == date(2026, 5, 4)
    # 삼일절 대체공휴일(3/2 월)과 주말을 건너뛴다
    assert business_days_before(date(2026, 3, 3), 1) == date(2026, 2, 27)


def test_business_days_before_across_chuseok():
    # 추석 연휴(9/24~26)와 일요일(27)을 건너뛴다
    assert business_days_before(date(2026, 9, 29), 1) == date(2026, 9, 28)
    assert business_days_before(date(2026, 9, 29), 2) == date(2026, 9, 23)


def test_business_days_before_across_year_boundary():
    assert business_days_before(date(2027, 1, 4), 1) == date(2026, 12, 31)


def test_negative_lead_days_rejected():
    with pytest.raises(ValueError):
        business_days_before(date(2026, 11, 23), -1)


def test_a_minute_precision_deadline_stays_open_until_the_minute_ends():
    deadline = "2026-11-19T23:59"
    assert not dday(deadline, datetime(2026, 11, 19, 23, 59, 30, tzinfo=KST)).closed
    assert dday(deadline, kst(2026, 11, 20, 0, 0)).closed
    assert dday("2026-11-19T18:00", kst(2026, 11, 19, 18, 1)).closed
