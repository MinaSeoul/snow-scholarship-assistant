"""생년월일로 나이 조건 판정 (data/condition_links.json의 birth_date 연결)"""
from datetime import date

import pytest

from app.services.judge import judge
from app.services.mock_portal import get_student_from_files
from app.services.scholarships import get_scholarship
from app.snowchat.messages import build_context
from tests.profile_factory import profile


def _result(birth: str, scholarship_id: str) -> str:
    student = profile(birth_date=date.fromisoformat(birth))
    reasons = judge(student, get_scholarship(scholarship_id), student_id="VS-0001").reasons
    return next(r for r in reasons if r.field == "birth_date").result


@pytest.mark.parametrize("birth, expected", [
    ("2001-08-03", "unmet"),   # 신청 시작일(2026-08-03)에 이미 만 25세
    ("2001-08-04", "manual"),  # 신청 기간 중 만 25세가 됨 → 신청 날짜에 따라 갈림
    ("2001-12-11", "manual"),
    ("2001-12-12", "met"),     # 마감일(2026-12-11)까지 만 24세
])
def test_age_24_or_under_uses_the_full_birth_date(birth, expected):
    assert _result(birth, "EX-2026-004") == expected


@pytest.mark.parametrize("birth, expected", [
    ("1995-10-26", "unmet"), ("1995-10-27", "met"), ("2008-10-27", "met"), ("2008-10-28", "unmet"),
])
def test_birth_date_range_includes_both_ends(birth, expected):
    assert _result(birth, "EX-2026-016") == expected


def test_after_date_condition():
    assert _result("2003-01-01", "EX-2026-026") == "met"
    assert _result("2002-12-31", "EX-2026-026") == "unmet"


def test_missing_birth_date_is_missing():
    reasons = judge(profile(birth_date=None), get_scholarship("EX-2026-026"), student_id="VS-0001").reasons
    assert next(r for r in reasons if r.field == "birth_date").result == "missing"


def test_condition_text_reads_as_a_birth_date():
    reasons = judge(get_student_from_files("VS-0001"), get_scholarship("EX-2026-026"), student_id="VS-0001").reasons
    message = next(r for r in reasons if r.field == "birth_date").message
    assert "2006년 5월 22일" in message and "2003년 1월 1일 이후 출생" in message


def test_birth_date_is_not_sent_to_the_chatbot():
    student = get_student_from_files("VS-0013")  # 2001-09-15: EX-2026-004에서 확인 필요
    context = build_context(judge(student, get_scholarship("EX-2026-004"), student_id="VS-0013"))
    assert "2001-09-15" not in context and "2001년 9월 15일" not in context
    assert "값 비공개" in context
