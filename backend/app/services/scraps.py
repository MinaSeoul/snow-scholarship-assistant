"""스크랩(관심 공고): 학생별 저장·조회·삭제

DB가 있어야 동작한다. DB가 꺼진 환경(DATABASE_URL 없음, 시드 실패)에서는 ScrapUnavailable.
스크랩 테이블은 시드가 지우지 않아서 서버를 다시 시작해도 남는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services.dates import now_kst


class ScrapUnavailable(RuntimeError):
    """DB를 쓸 수 없어서 스크랩을 저장·조회할 수 없다."""


def _engine():
    engine = get_engine()
    if engine is None or not db_enabled():
        raise ScrapUnavailable("스크랩은 DB가 필요해요")
    return engine


def list_scraps(student_id: str) -> list[tuple[str, str, bool]]:
    """(공고 id, 저장 시각, 마감 알림 켜짐) 최근 저장순."""
    return repository.read_scraps(_engine(), student_id)


def add_scrap(student_id: str, scholarship_id: str, alert_enabled: bool | None = None) -> tuple[str, bool]:
    """(저장 시각(처음 저장한 시각), 마감 알림 켜짐). 이미 저장돼 있어도 오류가 아니다.
    alert_enabled를 주지 않으면 새로 저장할 때는 꺼짐, 이미 저장돼 있으면 기존 값을 유지한다."""
    return repository.add_scrap(
        _engine(), student_id, scholarship_id, now_kst().isoformat(timespec="seconds"), alert_enabled
    )


def remove_scrap(student_id: str, scholarship_id: str) -> None:
    repository.remove_scrap(_engine(), student_id, scholarship_id)
