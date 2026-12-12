"""관리자 검수·수정: 상태 전이와 학생 쪽 반영

상태: pending(미검수) / approved(승인) / changed(승인 후 수정 중) / needs_check(확인 필요)
- 학생 API·판정·챗봇에는 승인본만 보인다: approved·changed 공고는 승인본(없으면 기본 공고), pending·needs_check는 숨긴다.
- 수정(draft)은 승인하기 전까지 학생에게 보이지 않는다. 되돌리기(discard)는 수정본을 버린다.
- DB가 있어야 동작한다. 기록이 없는 공고는 기본 공고의 review.status로 상태를 정한다(approved → 승인).

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging
from typing import Literal

from pydantic import BaseModel

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import Scholarship
from app.services.admin_auth import admin_id
from app.services.dates import now_kst
from app.services.admin_edits import (
    ChangeItem, EditableFields, EditError, apply_fields, fit_stored, check_email, diff_fields, fields_from_scholarship,
)

log = logging.getLogger("ssa.admin")

ReviewState = Literal["pending", "approved", "changed", "needs_check"]
HistoryAction = Literal["register", "edit", "approve", "flag", "discard"]
ADMIN_NAME = "장학팀 관리자"
VISIBLE_STATES = ("approved", "changed")


class AdminUnavailable(RuntimeError):
    """DB를 쓸 수 없어서 관리자 기능을 쓸 수 없다."""


class HistoryEntry(BaseModel):
    id: int | None = None
    at: str
    by: str
    action: HistoryAction
    note: str | None = None
    changes: list[ChangeItem]


class AdminRecord(BaseModel):
    state: ReviewState
    approved: EditableFields | None = None
    draft: EditableFields | None = None
    last_verified_at: str | None = None
    changed_at: str | None = None
    history: list[HistoryEntry] = []


def _engine():
    engine = get_engine()
    if engine is None or not db_enabled():
        raise AdminUnavailable("관리자 기능은 DB가 필요해요")
    return engine


def _now() -> str:
    """작업 시각 (한국 시간). 시연 모드(DEMO_TODAY)에서는 날짜가 시연 기준일이라 수정 내역이 시연 날짜와 맞는다."""
    return now_kst().isoformat(timespec="seconds")


def display_by(by: str) -> str:
    """수정 내역의 작업자 표시. 관리자 계정(ADMIN_ID)과 예전 기록의 이름은 모두 '장학팀 관리자'로 보여 준다."""
    return ADMIN_NAME if by in (ADMIN_NAME, admin_id()) else by


def reviewed_at(base: Scholarship) -> str | None:
    return base.review.reviewed_at.isoformat() if base.review.reviewed_at else None


def _default_record(base: Scholarship) -> AdminRecord:
    return AdminRecord(
        state="approved" if base.review.status == "approved" else "pending",
        last_verified_at=reviewed_at(base),
    )


def stored_fields(base: Scholarship, value: dict | None) -> EditableFields | None:
    return fit_stored(base, EditableFields.model_validate(value)) if value else None


def _parse(stored: dict, base: Scholarship) -> AdminRecord:
    return AdminRecord(
        state=stored["state"],
        approved=stored_fields(base, stored["approved"]),
        draft=stored_fields(base, stored["draft"]),
        last_verified_at=stored["last_verified_at"],
        changed_at=stored["changed_at"],
    )


def get_record(base: Scholarship, *, with_history: bool = True) -> AdminRecord:
    engine = _engine()
    stored = repository.read_edit(engine, base.id)
    record = _parse(stored, base) if stored else _default_record(base)
    if with_history:
        record.last_verified_at = record.last_verified_at or reviewed_at(base)
        record.history = [
            HistoryEntry.model_validate({**h, "by": display_by(h["by"])})
            for h in repository.read_changes(engine, base.id)
        ]
    return record


def _save(
    base: Scholarship, record: AdminRecord, action: HistoryAction, changes: list[ChangeItem], note: str | None,
    job: dict | None = None,
) -> AdminRecord:
    engine = _engine()
    entry = {"at": _now(), "by": admin_id(), "action": action, "note": note, "changes": [c.model_dump() for c in changes]}
    repository.save_edit(
        engine, base.id,
        {
            "state": record.state,
            "approved": record.approved.model_dump() if record.approved else None,
            "draft": record.draft.model_dump() if record.draft else None,
            "last_verified_at": record.last_verified_at,
            "changed_at": record.changed_at,
        },
        entry,
        job,
    )
    return get_record(base)


def save_draft(base: Scholarship, fields: EditableFields) -> tuple[AdminRecord, bool]:
    """수정본을 저장한다 (학생 화면에는 아직 반영 안 됨). 바뀐 게 없으면 (기존 기록, False). 값이 올바르지 않으면 EditError."""
    apply_fields(base, fields)  # 올바른 값인지 먼저 확인
    fields.contact_email = check_email(fields.contact_email)
    record = get_record(base, with_history=False)
    before = record.draft or record.approved or fields_from_scholarship(base)
    changes = diff_fields(before, fields, base)
    if not changes:
        return get_record(base), False
    record.draft = fields
    # 승인된 공고는 변경됨으로. 미검수·확인 필요는 그대로 둔다: 숨긴 공고는 승인하기 전에는 계속 숨겨야 한다.
    if record.state in VISIBLE_STATES:
        record.state = "changed"
    return _save(base, record, "edit", changes, None), True


def approve(base: Scholarship, note: str | None = None, fields: EditableFields | None = None) -> AdminRecord:
    """수정본(없으면 지금의 승인본)을 학생에게 보이는 승인본으로 만든다."""
    record = get_record(base, with_history=False)
    previous = record.approved or fields_from_scholarship(base)
    target = fields or record.draft or previous
    apply_fields(base, target)
    if fields is not None:
        target.contact_email = check_email(target.contact_email)
    changes = [] if record.state == "pending" else diff_fields(previous, target, base)
    # 학생에게 이미 보이던 공고(승인·변경됨)가 바뀐 경우에만 알린다. 숨겨졌다가 다시 보이게 되는 것은 알리지 않는다.
    job = None
    if changes and record.state in VISIBLE_STATES:
        job = {
            "before": previous.model_dump(),
            "after": target.model_dump(),
            "changes": [c.model_dump() for c in changes],
        }
    entry_changes = changes
    if record.state == "pending" and fields is not None:
        entry_changes = diff_fields(record.draft or previous, target, base)
    now = _now()
    record.state = "approved"
    record.approved = target
    record.draft = None
    record.last_verified_at = now
    if changes:
        record.changed_at = now
    saved = _save(base, record, "approve", entry_changes, note, job)
    if job is not None:
        # 승인은 이미 저장됐다. 알림 만들기가 실패해도 승인은 그대로이고, 작업이 남아 나중에 다시 시도한다.
        from app.services.notifications import process_pending

        process_pending()
    return saved


def flag(base: Scholarship, note: str) -> AdminRecord:
    """확인 필요로 표시한다: 학생 화면·판정·챗봇에서 숨긴다."""
    if not note.strip():
        raise EditError("확인이 필요한 이유를 적어 주세요")
    record = get_record(base, with_history=False)
    record.state = "needs_check"
    return _save(base, record, "flag", [], note.strip())


def discard(base: Scholarship) -> AdminRecord:
    """수정본을 버린다. 변경됨이면 이전 승인본으로 돌아간다."""
    record = get_record(base, with_history=False)
    record.draft = None
    if record.state == "changed":
        record.state = "approved"
    return _save(base, record, "discard", [], None)


def remove(base: Scholarship) -> None:
    record = get_record(base, with_history=False)
    if record.state in VISIBLE_STATES:
        raise EditError("학생에게 보이는 공고는 먼저 숨긴 뒤 삭제해 주세요")
    name = (record.approved or fields_from_scholarship(base)).name
    repository.delete_scholarship(_engine(), base.id, name, admin_id(), _now())


# ---------- 학생 쪽 반영 (services/scholarships.py가 부른다) ----------

def overlay(items: list[Scholarship], edits: dict[str, dict]) -> list[Scholarship]:
    """기본 공고에 관리자 승인 상태를 반영한다. 숨길 공고는 빼고, 승인본이 있으면 그 값으로 바꾼다."""
    result: list[Scholarship] = []
    for item in items:
        edited = overlay_one(item, edits.get(item.id))
        if edited is not None:
            result.append(edited)
    return result


def overlay_one(item: Scholarship, stored: dict | None) -> Scholarship | None:
    if stored is None:
        return item if item.review.status == "approved" else None
    if stored["state"] not in VISIBLE_STATES:
        return None
    if not stored["approved"]:
        return item
    try:
        return apply_fields(item, stored_fields(item, stored["approved"]))
    except (EditError, ValueError):
        # 기본 공고가 바뀌어 승인본을 더는 적용할 수 없는 경우. 서비스는 계속하고 기본 공고를 쓴다.
        log.exception("%s: 승인본을 적용하지 못해 기본 공고를 써요", item.id)
        return item
