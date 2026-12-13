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


# ---- 공고 원문 주소·제출 서류(발급처) 맥락 (feat/counsel-web-source) ----
from app.models import Document, Issuer  # noqa: E402


def _sch(**kw):
    base = dict(contact_email=None, contact_phone=None, extra_notes=[], notice_text="", source_url=None, documents=[])
    return SimpleNamespace(**{**base, **kw})


def test_source_url_line_takes_first_url():
    sch = _sch(source_url="원문: https://example.org/a?no=1, 첨부 https://example.org/b")
    assert notice_context(sch) == "[공고 원문 주소] https://example.org/a?no=1"


def test_documents_with_issuers():
    issuers = {"cert": Issuer(id="cert", document="재학증명서", where="교내", how="발급기. 문의 02-123-4567", url="https://cert.example.org")}
    sch = _sch(documents=[
        Document(name="재학 증명서", required=True, issuer_id="cert"),
        Document(name="추천서", required=False, issuer_id=None),
        Document(name="통장 사본", required=True, issuer_id="nope"),
    ])
    block = notice_context(sch, issuers)
    assert block.splitlines() == [
        "[제출 서류]",
        "- 재학 증명서 | 필수 | 교내 발급 | 발급 방법 발급기. 문의 (전화번호는 발급처 주소에서 확인) | 주소 https://cert.example.org",
        "- 추천서 | 해당자만 | 학생이 준비하는 서류(발급처 없음)",
        "- 통장 사본 | 필수 | 발급처 정보 없음",
    ]


def test_documents_skipped_without_issuers():
    sch = _sch(documents=[Document(name="추천서", required=True, issuer_id=None)])
    assert notice_context(sch) == ""
