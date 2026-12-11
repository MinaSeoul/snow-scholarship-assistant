"""챗봇 맥락의 메일·전화: 값 대신 화면 위치 안내 (SNOWCHAT 가드레일이 맥락까지 마스킹해서)"""
from types import SimpleNamespace

import pytest

from app.models import ExtraNote
from app.snowchat.messages import NOTE_EMAIL, NOTE_PHONE, extra_notes_block, hide_contacts, notice_context


@pytest.mark.parametrize("text, contacts", [
    ("new-office@example.org 로 보내 주세요", ["new-office@example.org"]),
    ("문의 02-123-4567", ["02-123-4567"]),
    ("010-1234-5678 또는 010.1234.5678", ["010-1234-5678", "010.1234.5678"]),
    ("대표번호 1588-1234", ["1588-1234"]),
    ("01012345678", ["01012345678"]),
])
def test_hides_emails_and_phones(text, contacts):
    hidden = hide_contacts(text)
    assert all(c not in hidden for c in contacts)
    assert NOTE_EMAIL in hidden or NOTE_PHONE in hidden


@pytest.mark.parametrize("text", [
    "재단 마감이 2026-12-24 18:00로 연장됐어요",
    "학기당 최대 300만원, 1,000원 수수료",
    "평점 3.8/4.3 이상, 2003년 1월 1일 이후 출생자",
    "2026-2학기 접수, 1999-2000년생",
])
def test_keeps_dates_amounts_and_scores(text):
    assert hide_contacts(text) == text


def test_extra_notes_keep_text_but_not_contacts():
    sch = SimpleNamespace(extra_notes=[ExtraNote(kind="제출처·연락처", text="12/10부터 제출 메일이 new@example.org 로 바뀌었어요. 문의 02-123-4567")])
    block = extra_notes_block(sch)
    assert "12/10부터 제출 메일이" in block
    assert "new@example.org" not in block and "02-123-4567" not in block
    assert NOTE_EMAIL in block and NOTE_PHONE in block


def test_contact_line_points_to_screen():
    sch = SimpleNamespace(contact_email="apply@example.org", contact_phone="02-123-4567", extra_notes=[], notice_text="")
    line = notice_context(sch)
    assert line == "[제출·문의처] 제출·문의 메일·문의 전화 있음 → 안내 화면 「장학금 요약」의 「제출·문의」에서 확인"
    assert "apply@example.org" not in line


def test_no_contact_no_line():
    sch = SimpleNamespace(contact_email=None, contact_phone="", extra_notes=[], notice_text="")
    assert notice_context(sch) == ""
