"""마감 알림: 알림을 켠 관심 공고의 마감 D-7·D-1 알림 (알림함 + 메일)

- 대상: 스크랩 중 alert_enabled가 켜진 공고. 연중 수시 공고와 이미 마감한 공고는 제외.
- 마감: 아직 지나지 않은 마감(교내·재단) 중 가장 빠른 것.
- 단계: 마감까지 1일 이내(당일 포함)면 d1, 2~7일이면 d7. 같은 (학생, 공고, 마감, 단계)에는 한 번만 알린다.
  마감일이 바뀌면(관리자가 수정) 새 알림이 간다. 알림을 늦게 켜거나 호출이 며칠 빠져도 그 시점의 단계 알림이 한 번 간다.
- 알림함 알림은 학생이 알림함을 열 때 바로 만든다 (외부 서비스와 호출 주기에 의존하지 않는다).
- 메일은 하루 1회 보호된 호출(POST /internal/deadline-alerts/run)로 보낸다. 이메일이 없는 학생, 마감이 지난 알림, 보내기 직전에 스크랩·알림을 껐거나
  마감이 바뀐 알림, 메일 설정이 없는 환경에서는 보내지 않는다. 실패하면 3번까지 다시 시도한다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging
import re
from datetime import datetime
from typing import Any

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import Scholarship
from app.services import mail, mail_templates
from app.services.dates import dday_pair, deadline_text, is_past_deadline, now_kst, parse_deadline
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship

log = logging.getLogger("ssa.deadline_alerts")

MAX_MAIL_ATTEMPTS = 3
D7_DAYS = 7
D1_DAYS = 1


def _iso(value: datetime | None) -> str | None:
    return deadline_text(value)


def due_stage(scholarship: Scholarship, now: datetime) -> dict[str, Any] | None:
    """지금 알려야 하는 마감 단계. 없으면 None. {stage, kind, deadline, days_left}"""
    if scholarship.rolling:
        return None
    pair = dday_pair(_iso(scholarship.deadlines.school), _iso(scholarship.deadlines.foundation), now)
    open_ = [(kind, d) for kind, d in (("school", pair.school), ("foundation", pair.foundation)) if d and not d.closed]
    if not open_:
        return None
    kind, d = min(open_, key=lambda item: item[1].deadline_date)  # 같으면 교내가 먼저
    if d.days_left <= D1_DAYS:
        stage = "d1"
    elif d.days_left <= D7_DAYS:
        stage = "d7"
    else:
        return None
    return {"stage": stage, "kind": kind, "deadline": d.deadline, "days_left": d.days_left}


def _engine():
    engine = get_engine()
    return engine if engine is not None and db_enabled() else None


def generate_for_student(student_id: str, now: datetime | None = None) -> int:
    """그 학생의 알림 켠 관심 공고 중 지금 알릴 것을 알림함에 만든다. 새로 만든 개수.

    어떤 오류도 밖으로 올리지 않는다 (알림함 조회를 막지 않는다).
    """
    engine = _engine()
    if engine is None:
        return 0
    now = now or now_kst()
    created = 0
    try:
        scraps = repository.read_alert_scraps(engine, student_id)
        if not scraps:
            return 0
        student = get_student(student_id)
        has_email = bool(student and student.email)
        for _, scholarship_id in scraps:
            scholarship = get_scholarship(scholarship_id)  # 관리자가 숨긴 공고는 None
            due = due_stage(scholarship, now) if scholarship else None
            if due is None:
                continue
            title, body = mail_templates.notification_text(
                scholarship.name, due["stage"], due["kind"], due["deadline"], due["days_left"]
            )
            stamp = now.isoformat(timespec="seconds")
            alert = {
                "student_id": student_id, "scholarship_id": scholarship_id, "deadline": due["deadline"],
                "deadline_kind": due["kind"], "stage": due["stage"], "created_at": stamp,
                "mail_status": "pending" if has_email else "skipped", "mail_attempts": 0,
                "mail_error": None if has_email else "no_email", "mail_sent_at": None,
            }
            notification = {
                "student_id": student_id, "scholarship_id": scholarship_id, "kind": f"deadline_{due['stage']}",
                "title": title, "body": body, "created_at": stamp, "read_at": None,
                "data": {"stage": due["stage"], "deadline": due["deadline"], "deadline_kind": due["kind"],
                         "days_left": due["days_left"]},
            }
            if repository.create_deadline_alert(engine, alert, notification) is not None:
                created += 1
    except Exception:
        log.exception("마감 알림을 만들지 못했어요")
    return created


def generate_all(now: datetime | None = None) -> int:
    """알림을 켠 모든 학생의 마감 알림을 만든다."""
    engine = _engine()
    if engine is None:
        return 0
    now = now or now_kst()
    students = sorted({student_id for student_id, _ in repository.read_alert_scraps(engine)})
    return sum(generate_for_student(student_id, now) for student_id in students)


def _expired(deadline: str, now: datetime) -> bool:
    try:
        return is_past_deadline(parse_deadline(deadline)[1], now)
    except Exception:
        return False


def send_pending_mails(now: datetime | None = None, limit: int = 50) -> dict[str, int]:
    """보낼 차례인 마감 알림 메일을 보낸다. 메일 설정이 없으면 아무것도 바꾸지 않고 not_configured에 개수만 센다."""
    result = {"sent": 0, "failed": 0, "skipped": 0, "not_configured": 0}
    engine = _engine()
    if engine is None:
        return result
    now = now or now_kst()
    queue = repository.read_mail_queue(engine, MAX_MAIL_ATTEMPTS, limit)
    if not mail.mail_settings().configured:
        result["not_configured"] = len(queue)
        return result
    stamp = now.isoformat(timespec="seconds")
    for alert in queue:
        alert_id = alert["id"]
        try:
            if _expired(alert["deadline"], now):
                repository.update_alert_mail(engine, alert_id, "skipped", "expired")
                result["skipped"] += 1
                continue
            student = get_student(alert["student_id"])
            scholarship = get_scholarship(alert["scholarship_id"])
            if student is None or not student.email or scholarship is None:
                reason = "no_email" if student is not None and not student.email else "unavailable"
                repository.update_alert_mail(engine, alert_id, "skipped", reason)
                result["skipped"] += 1
                continue
            # 알림을 만든 뒤 학생이 스크랩·알림을 껐거나 관리자가 마감을 바꿨으면 옛 알림을 메일로 보내지 않는다.
            if (alert["student_id"], alert["scholarship_id"]) not in repository.read_alert_scraps(engine, alert["student_id"]):
                repository.update_alert_mail(engine, alert_id, "skipped", "alert_off")
                result["skipped"] += 1
                continue
            due = due_stage(scholarship, now)
            if due is None or due["deadline"] != alert["deadline"]:
                repository.update_alert_mail(engine, alert_id, "skipped", "deadline_changed")
                result["skipped"] += 1
                continue
            days_left = due["days_left"]
            subject, text, html = mail_templates.render_deadline_mail(
                student_name=student.display_name, scholarship_id=scholarship.id, name=scholarship.name,
                stage=alert["stage"], kind=alert["deadline_kind"], deadline=alert["deadline"], days_left=days_left,
                source_url=_first_url(scholarship.source_url),
            )
            sent = mail.send_mail(student.email, subject, text, html)
            if sent.status == "sent":
                repository.update_alert_mail(engine, alert_id, "sent", None, sent_at=stamp, attempt=True)
                result["sent"] += 1
            else:
                repository.update_alert_mail(engine, alert_id, "failed", sent.error, attempt=True)
                result["failed"] += 1
        except Exception:
            log.exception("마감 알림 메일 %s을 처리하지 못했어요", alert_id)
            repository.update_alert_mail(engine, alert_id, "failed", "internal_error", attempt=True)
            result["failed"] += 1
    return result


def _days_left(deadline: str, now: datetime) -> int:
    return (parse_deadline(deadline)[0] - now.date()).days


def _first_url(text: str | None) -> str | None:
    match = re.search(r"https?://[^\s,|<>\"]+", text or "")
    return match.group(0).rstrip(";") if match else None


def run_daily(now: datetime | None = None) -> dict[str, Any]:
    """하루 1회 작업: 모든 학생의 알림을 만들고 메일을 보낸다."""
    now = now or now_kst()
    created = generate_all(now)
    return {"alerts_created": created, "mail": send_pending_mails(now)}
