"""학생에게 보여 주는 "마지막 확인 시각"과 "변경됨" 시각

- last_verified_at: 장학팀이 이 공고를 마지막으로 확인(승인)한 시각. 관리자가 승인한 적이 있으면 그 시각(한국 시간 +09:00),
  없으면 공고 검수일(review.reviewed_at, 날짜만이라 "YYYY-MM-DD")
- changed_at: 승인하면서 **내용이 실제로 바뀐** 마지막 시각(한국 시간). 바뀐 적이 없으면 None
  (화면의 "변경됨" 배지·알림이 쓴다. 승인했지만 바뀐 게 없으면 last_verified_at만 갱신된다)

DB가 없거나 읽지 못하면 공고 검수일만 쓴다 (학생 API를 막지 않는다).

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Iterable

from app.models import Scholarship

log = logging.getLogger("ssa.verification")
KST = timezone(timedelta(hours=9))


def _kst(text: str | None) -> str | None:
    """DB에 UTC로 저장된 시각을 한국 시간(+09:00) 문자열로. 날짜만 있으면 날짜 그대로."""
    if not text:
        return None
    if len(text) <= 10:  # 날짜만 있는 값(공고 검수일)은 시각을 만들어 내지 않고 날짜 그대로
        try:
            return date.fromisoformat(text).isoformat()
        except ValueError:
            return None
    try:
        value = datetime.fromisoformat(text)
    except ValueError:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(KST).isoformat(timespec="seconds")


def verification_for(scholarship: Scholarship, stored: dict | None) -> tuple[str | None, str | None]:
    """(last_verified_at, changed_at). stored는 관리자 검수 기록(없으면 None)."""
    last = _kst((stored or {}).get("last_verified_at"))
    if last is None and scholarship.review.reviewed_at:
        last = scholarship.review.reviewed_at.isoformat()
    return last, _kst((stored or {}).get("changed_at"))


def _engine():
    from app.db.session import db_enabled, get_engine

    engine = get_engine()
    return engine if engine is not None and db_enabled() else None


def read_verifications(scholarships: Iterable[Scholarship]) -> dict[str, tuple[str | None, str | None]]:
    """공고 id → (last_verified_at, changed_at). DB를 한 번만 읽는다."""
    items = list(scholarships)
    edits: dict[str, dict] = {}
    engine = _engine()
    if engine is not None:
        try:
            from app.db.repository import read_edits

            edits = read_edits(engine)
        except Exception:
            log.exception("검수 기록을 읽지 못해 공고 검수일만 써요")
    return {s.id: verification_for(s, edits.get(s.id)) for s in items}


def read_verification(scholarship: Scholarship) -> tuple[str | None, str | None]:
    return read_verifications([scholarship])[scholarship.id]
