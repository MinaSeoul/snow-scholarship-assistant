"""개인정보 활용 동의: 학생마다 최초 1회 (2차 멘토링 피드백 4-2)

로그인할 때마다 동의를 받지 않고, 동의 기록이 없거나 약관 버전이 바뀌었을 때만 다시 받는다.
기록은 consents 테이블에 둔다. 시드가 서버를 시작할 때마다 virtual_students를 비우고 다시 넣으므로
그 테이블에 두면 재시작마다 초기화된다 → 시드가 지우지 않는 별도 테이블.
DB를 쓸 수 없는 환경(DATABASE_URL 없음, 시드 실패)에서는 서버 프로세스 메모리에 둔다 (재시작하면 사라짐).

담당: ① 백엔드·판정 / 화면: PortalLogin
"""
from __future__ import annotations

from dataclasses import dataclass

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services.dates import now_kst

# 동의 문구를 바꾸면 버전을 올린다 → 이전 버전에 동의한 학생은 다시 동의 화면을 본다
TERMS_VERSION = "2026-12-10"

# 수집 목적 (2차 멘토링 4-2). 화면은 이 목록을 그대로 보여 준다
PURPOSES: list[str] = [
    "맞춤 장학금 추천: 학적·성적·경제 상황·자격 정보로 지원 가능 여부를 판정해요",
    "지원 편의: 마감일·준비 서류·지원서 작성을 안내해요",
    "외부 장학금 수혜 신고: 교외 장학금 수혜 내역을 확인하고 학교에 신고할 내용을 안내해요",
]

# 활용하는 정보 묶음 (프로필 화면의 5개 영역 + 연락처)
ITEMS: list[str] = ["학적·성적", "경제 상황·기존 지원", "지역·기본 자격", "특수 자격", "취업·재직·활동", "이메일(마감 알림)"]

_memory: dict[str, dict] = {}  # DB가 없을 때만 쓴다


@dataclass(frozen=True)
class ConsentStatus:
    consented: bool  # 지금 약관 버전에 동의했는가
    consented_at: str | None  # 마지막으로 동의한 시각 (이전 버전 동의여도 남는다)
    agreed_version: str | None  # 마지막으로 동의한 약관 버전


def _engine():
    engine = get_engine()
    return engine if engine is not None and db_enabled() else None


def _read(student_id: str) -> dict | None:
    engine = _engine()
    return repository.read_consent(engine, student_id) if engine else _memory.get(student_id)


def get_consent(student_id: str) -> ConsentStatus:
    record = _read(student_id)
    if record is None:
        return ConsentStatus(consented=False, consented_at=None, agreed_version=None)
    return ConsentStatus(
        consented=record["terms_version"] == TERMS_VERSION,
        consented_at=record["consented_at"],
        agreed_version=record["terms_version"],
    )


def record_consent(student_id: str) -> ConsentStatus:
    """지금 약관 버전으로 동의를 저장한다. 이미 동의했으면 처음 동의한 시각을 그대로 둔다."""
    current = get_consent(student_id)
    if current.consented:
        return current
    now = now_kst().isoformat(timespec="seconds")
    engine = _engine()
    if engine:
        repository.save_consent(engine, student_id, TERMS_VERSION, PURPOSES, now)
    else:
        _memory[student_id] = {"terms_version": TERMS_VERSION, "purposes": list(PURPOSES), "consented_at": now}
    return ConsentStatus(consented=True, consented_at=now, agreed_version=TERMS_VERSION)


def clear_memory() -> None:
    """(테스트용) DB 없이 저장한 동의 기록을 비운다."""
    _memory.clear()
