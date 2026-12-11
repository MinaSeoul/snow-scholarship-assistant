"""변경 알림: 관리자가 승인한 변경을 그 공고를 스크랩한 학생의 알림함에 만든다

- 승인할 때 같은 트랜잭션에서 "알림 작업"(notification_jobs)을 저장하고, 여기서 처리한다.
- 처리에 실패해도 승인은 그대로다. 작업이 pending으로 남아 서버 시작, 알림함 열기, 관리자 목록 조회 때 다시 시도하고,
  5번 실패하면 failed로 표시해 관리자가 다시 시도할 수 있다.
- 같은 (학생, 변경)의 알림은 한 번만 만든다 (다시 시도해도 중복이 생기지 않음).
- 대상은 그 공고를 스크랩한 학생만이다 (마감 알림 설정과 상관없이). 판정이 바뀐 학생의 알림에는 이전·이후 판정을 담는다.
- 판정은 읽을 때마다 새로 계산되므로 여기서 판정을 저장하지 않는다. 바뀐 사실을 알리려고 승인 전·후를 비교할 뿐이다.
- 학생당 최근 100건만 보관한다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging
import re

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services.admin_edits import ChangeItem, EditableFields, apply_fields, fields_from_scholarship
from app.services.dates import now_kst
from app.services.condition_checks import checks_for
from app.services.judge import FIELD_LABELS, judge
from app.services.mock_portal import get_student

log = logging.getLogger("ssa.notifications")

MAX_ATTEMPTS = 5
KEEP_PER_STUDENT = 100
MAX_CHANGES_IN_DATA = 5
MAX_CHANGES_IN_BODY = 3

# 한 승인에 여러 종류가 섞이면 앞의 것이 알림의 제목·종류가 된다
KIND_PRIORITY = ("deadline_set", "deadline_shortened", "condition_changed", "deadline_extended", "info_changed")
KIND_TITLES = {
    "deadline_set": "마감일이 생겼어요",
    "deadline_shortened": "마감이 앞당겨졌어요",
    "condition_changed": "지원 조건이 바뀌었어요",
    "deadline_extended": "마감이 연장됐어요",
    "info_changed": "공고 내용이 바뀌었어요",
}
DEADLINE_KEYS = ("deadline_school", "deadline_foundation")


# ---------- 분류와 문구 (순수 함수) ----------

def _rolling_ended(changes: list[ChangeItem]) -> bool:
    return any(c.key == "rolling" and c.after == "아니요" for c in changes)


def classify(changes: list[ChangeItem]) -> list[str]:
    """바뀐 항목에서 변경 종류를 뽑는다. 우선순위 순서로 중복 없이."""
    kinds: set[str] = set()
    rolling_ended = _rolling_ended(changes)
    for change in changes:
        if rolling_ended and change.key in (*DEADLINE_KEYS, "rolling"):
            kinds.add("deadline_set")
        elif change.key in DEADLINE_KEYS:
            before, after = change.before.strip(), change.after.strip()
            if before and after:
                # "YYYY-MM-DDTHH:mm" 형식이라 글자 순서가 시간 순서와 같다
                kinds.add("deadline_shortened" if after < before else "deadline_extended")
            elif after and not before:
                kinds.add("deadline_extended")  # 없던 마감이 생김
            else:
                kinds.add("info_changed")  # 마감이 없어짐
        elif change.key.startswith("conditions."):
            kinds.add("condition_changed")
        else:
            kinds.add("info_changed")
    return [k for k in KIND_PRIORITY if k in kinds]


MAX_SHOW_CHARS = 80


def _show(value: str) -> str:
    if not value:
        return "없음"
    if re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", value):
        return value.replace("T", " ")
    text = " / ".join(line.strip() for line in value.splitlines() if line.strip())
    return text if len(text) <= MAX_SHOW_CHARS else text[: MAX_SHOW_CHARS - 1] + "…"


def change_label(change: ChangeItem, base) -> str:
    """알림에 보일 항목 이름. 조건은 조건 종류의 한국어 이름으로."""
    if change.key.startswith("conditions."):
        try:
            field = base.conditions[int(change.key.split(".")[1])].field
        except (ValueError, IndexError):
            return change.label
        return FIELD_LABELS.get(field, field)
    return change.label


def build_text(
    name: str,
    kinds: list[str],
    changes: list[tuple[str, str, str]],
    label_before: str,
    label_after: str,
    status_changed: bool,
) -> tuple[str, str]:
    """(제목, 본문). changes는 (항목 이름, 이전, 이후)."""
    title = f"{KIND_TITLES[kinds[0]]} · {name}"
    lines = [f"{label}: {_show(before)} → {_show(after)}" for label, before, after in changes[:MAX_CHANGES_IN_BODY]]
    if len(changes) > MAX_CHANGES_IN_BODY:
        lines.append(f"외 {len(changes) - MAX_CHANGES_IN_BODY}개 항목")
    if status_changed:
        lines.append(f"내 판정: {label_before} → {label_after}")
        lines.append("판정은 바뀐 공고 내용을 기준으로 다시 계산했어요. 공고 원문을 확인해 주세요.")
    else:
        lines.append("공고 원문을 확인해 주세요.")
    return title, "\n".join(lines)


# ---------- 작업 처리 ----------

def _process_job(engine, job: dict) -> int:
    """작업 하나를 처리하고 새로 만든 알림 수를 돌려준다. 오류는 그대로 올린다."""
    payload = job["payload"]
    base = repository.read_scholarship(engine, job["scholarship_id"])
    if base is None:
        return 0  # 공고가 없어졌으면 알릴 것이 없다
    changes = [ChangeItem.model_validate(c) for c in payload["changes"]]
    kinds = classify(changes)
    if not kinds:
        return 0
    before_s = apply_fields(base, EditableFields.model_validate(payload["before"]))
    after_s = apply_fields(base, EditableFields.model_validate(payload["after"]))
    labeled = [(change_label(c, base), c.before, c.after) for c in changes]
    if _rolling_ended(changes):
        after_fields = fields_from_scholarship(after_s)
        deadlines = [
            (label, "상시", value)
            for label, value in (("교내 마감", after_fields.deadline_school), ("재단 마감", after_fields.deadline_foundation))
            if value
        ]
        shown = deadlines + [row for c, row in zip(changes, labeled) if c.key not in (*DEADLINE_KEYS, "rolling")]
    else:
        shown = labeled
    created = 0
    failed: list[str] = []
    now = now_kst().isoformat(timespec="seconds")
    for student_id in repository.read_scrapers(engine, job["scholarship_id"]):
        try:
            student = get_student(student_id)
            if student is None:
                continue
            checks = checks_for(student_id, job["scholarship_id"])  # 학생이 직접 확인한 조건 (변경 전후 같은 값)
            result_before = judge(student, before_s, student_id=student_id, checks=checks)
            result_after = judge(student, after_s, student_id=student_id, checks=checks)
            status_changed = result_before.status != result_after.status
            title, body = build_text(
                after_s.name, kinds, shown, result_before.label, result_after.label, status_changed
            )
            row = {
                "student_id": student_id,
                "scholarship_id": job["scholarship_id"],
                "change_id": job["change_id"],
                "kind": kinds[0],
                "title": title,
                "body": body,
                "data": {
                    "kinds": kinds,
                    "changes": [
                        {"key": c.key, "label": label, "before": c.before[:300], "after": c.after[:300]}
                        for c, (label, _, _) in zip(changes, labeled)
                    ][:MAX_CHANGES_IN_DATA],
                    "status_before": result_before.status,
                    "status_after": result_after.status,
                    "label_before": result_before.label,
                    "label_after": result_after.label,
                    "status_changed": status_changed,
                    "change_id": job["change_id"],
                },
                "created_at": now,
                "read_at": None,
            }
            if repository.insert_notification(engine, row):
                created += 1
            repository.trim_notifications(engine, student_id, KEEP_PER_STUDENT)
        except Exception as exc:  # 한 학생의 오류가 뒤 학생의 알림을 막지 않게 한다
            log.exception("학생 %s의 변경 알림을 만들지 못했어요", student_id)
            failed.append(f"{student_id}: {type(exc).__name__}")
    if failed:  # 나머지는 모두 처리한 뒤 실패로 올려 작업을 다시 시도하게 한다 (이미 만든 알림은 중복으로 만들어지지 않는다)
        raise RuntimeError("일부 학생의 알림 생성 실패: " + ", ".join(failed[:5]))
    return created


def process_pending(limit: int = 20) -> dict[str, int]:
    """대기 중인 알림 작업을 처리한다. 어떤 오류도 밖으로 내보내지 않는다 (승인·조회·서버 시작을 막지 않음).

    돌려주는 값: done(끝낸 작업), failed(이번에 실패한 작업), notifications(새로 만든 알림)
    """
    result = {"done": 0, "failed": 0, "notifications": 0}
    try:
        engine = get_engine()
        if engine is None or not db_enabled():
            return result
        jobs = repository.read_pending_jobs(engine, limit)
    except Exception:
        log.exception("알림 작업을 읽지 못했어요")
        return result
    for job in jobs:
        try:
            result["notifications"] += _process_job(engine, job)
            repository.mark_job_done(engine, job["change_id"], now_kst().isoformat(timespec="seconds"))
            result["done"] += 1
        except Exception as exc:
            log.exception("알림 작업 %s 처리에 실패했어요 (다시 시도해요)", job["change_id"])
            result["failed"] += 1
            try:
                repository.mark_job_error(engine, job["change_id"], f"{type(exc).__name__}: {exc}", MAX_ATTEMPTS)
            except Exception:
                log.exception("알림 작업 %s의 실패를 기록하지 못했어요", job["change_id"])
    return result
