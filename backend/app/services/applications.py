"""나의 장학금: 지원중·수혜 여부 저장과 수혜 여부 확인 알림

- 관심 공고(scraps)와 따로 저장한다. 관심 공고에서 지원을 시작하면 관심 공고에서 빠지고, 취소하면 돌아간다.
  관심 공고를 거치지 않고 상세 화면에서 바로 지원할 수도 있다.
- 지원 준비 중인 공고도 관심 공고처럼 마감 알림(D-7·D-1)을 보낸다 (기본 켜짐, repository.read_alert_scraps).
- 수혜 여부 확인 알림: 지원 준비 중인 공고의 결과가 나왔을 시기에 알림함에 한 번 묻는다.
    · 공고에 합격(수혜) 발표일(announce_at)이 있으면 그다음 날부터
    · 없으면 마지막 마감(교내·재단 중 늦은 것) 뒤 AWARD_WAIT_DAYS일부터
    · 마감이 없거나 연중 수시 공고면 지원을 시작한 날 뒤 AWARD_WAIT_DAYS일부터
  알림함을 열 때 만든다 (마감 알림과 같은 방식, 외부 호출 주기에 의존하지 않는다).
- 학생이 수혜 확정을 입력하면 관리자 수혜 학생 CSV에 들어간다 (services/recipients.py).

DB가 있어야 동작한다. DB가 꺼진 환경에서는 ApplicationUnavailable.

담당: ② 학생 화면 (나의 장학금)
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import Scholarship
from app.services.dates import now_kst
from app.services.scholarships import get_scholarship

log = logging.getLogger("ssa.applications")

AWARD_WAIT_DAYS = 30
STATUSES = ("applying", "awarded", "not_awarded")


class ApplicationUnavailable(RuntimeError):
    """DB를 쓸 수 없어서 지원 기록을 저장·조회할 수 없다."""


def _engine():
    engine = get_engine()
    if engine is None or not db_enabled():
        raise ApplicationUnavailable("나의 장학금은 DB가 필요해요")
    return engine


def _stamp(now: datetime | None = None) -> str:
    return (now or now_kst()).isoformat(timespec="seconds")


def ask_from(scholarship: Scholarship | None, applied_at: str) -> date:
    """수혜 여부를 물어볼 수 있는 첫 날."""
    started = datetime.fromisoformat(applied_at).date()
    if scholarship is None:
        return started + timedelta(days=AWARD_WAIT_DAYS)
    if scholarship.announce_at:
        return scholarship.announce_at + timedelta(days=1)
    deadlines = [d for d in (scholarship.deadlines.school, scholarship.deadlines.foundation) if d is not None]
    if scholarship.rolling or not deadlines:
        return started + timedelta(days=AWARD_WAIT_DAYS)
    return max(deadlines).date() + timedelta(days=AWARD_WAIT_DAYS)


def ask_basis(scholarship: Scholarship | None) -> str:
    """언제부터 묻는지의 기준: announce(발표일 다음 날) / deadline(마감 뒤 30일) / applied(지원 시작 뒤 30일)."""
    if scholarship is None:
        return "applied"
    if scholarship.announce_at:
        return "announce"
    if scholarship.rolling or not (scholarship.deadlines.school or scholarship.deadlines.foundation):
        return "applied"
    return "deadline"


def list_applications(student_id: str) -> list[dict]:
    return repository.read_applications(_engine(), student_id)


def get_application(student_id: str, scholarship_id: str) -> dict | None:
    return repository.read_application(_engine(), student_id, scholarship_id)


def start(student_id: str, scholarship_id: str) -> dict:
    return repository.start_application(_engine(), student_id, scholarship_id, _stamp())


def cancel(student_id: str, scholarship_id: str) -> bool:
    """관심 공고로 되돌렸으면 True."""
    return repository.cancel_application(_engine(), student_id, scholarship_id, _stamp())


def update(
    student_id: str, scholarship_id: str, *, alert_enabled: bool | None = None,
    status: str | None = None, amount: int | None = None,
) -> dict | None:
    if status is not None and status not in STATUSES:
        raise ValueError(f"알 수 없는 상태: {status}")
    return repository.update_application(
        _engine(), student_id, scholarship_id, _stamp(), alert_enabled=alert_enabled, status=status, amount=amount
    )


def notification_text(name: str) -> tuple[str, str]:
    title = f"수혜 결과를 알려 주세요 · {name}"
    body = (
        "지원한 장학금의 결과가 나왔을 시기예요.\n"
        "'나의 장학금'에서 받았는지 알려 주시면 지원 기록이 정리돼요. 수혜 명단은 장학팀만 확인해요."
    )
    return title, body


def generate_award_checks(student_id: str, now: datetime | None = None) -> int:
    """물어볼 때가 된 지원 준비 중 공고마다 수혜 여부 확인 알림을 만든다. 새로 만든 개수.

    어떤 오류도 밖으로 올리지 않는다 (알림함 조회를 막지 않는다).
    """
    engine = get_engine()
    if engine is None or not db_enabled():
        return 0
    now = now or now_kst()
    created = 0
    try:
        for app in repository.read_award_ask_targets(engine, student_id):
            scholarship = get_scholarship(app["scholarship_id"])  # 관리자가 숨긴 공고는 None
            if scholarship is None:
                continue
            first = ask_from(scholarship, app["applied_at"])
            if now.date() < first:
                continue
            title, body = notification_text(scholarship.name)
            stamp = _stamp(now)
            notification = {
                "student_id": student_id, "scholarship_id": app["scholarship_id"], "kind": "award_check",
                "title": title, "body": body, "created_at": stamp, "read_at": None,
                "data": {"ask_from": first.isoformat(), "basis": ask_basis(scholarship)},
            }
            if repository.create_award_check(engine, app["id"], notification, stamp):
                created += 1
    except Exception:
        log.exception("수혜 여부 확인 알림을 만들지 못했어요")
    return created


def awarded_students(scholarship_id: str) -> list[tuple[str, int | None]]:
    """그 공고에 수혜 확정을 입력한 (학생 id, 금액). DB가 없으면 빈 목록."""
    engine = get_engine()
    if engine is None or not db_enabled():
        return []
    try:
        return repository.read_awarded(engine, scholarship_id)
    except Exception:
        log.exception("수혜 확정 목록을 읽지 못했어요")
        return []
