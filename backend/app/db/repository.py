"""공고·발급처·이력·가상 학생을 돌려주는 함수 (DB에서 읽기, 파일에서 DB로 넣기)

서비스는 db_enabled()일 때만 여기서 읽고, 아니면 파일에서 읽는다 (각 services/*.py).
시드는 테이블을 비우고 파일의 내용을 전부 다시 넣는다. 한 트랜잭션이라 실패하면 이전 상태가 그대로 남는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging

from pydantic import ValidationError
from sqlalchemy import Engine, delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.migrate import ensure_columns
from app.db.tables import (
    ApplicationRow, Base, ConditionCheckRow, ConsentRow, DeadlineAlertRow, DeletedScholarshipRow, ExperienceFileRow, HistoryTableRow, IssuerRow, ManualScholarshipRow, MasterEssayRow,
    NotificationJobRow, NotificationRow, ProfileEditRow, ScholarshipChangeRow, ScholarshipEditRow, ScholarshipFileRow,
    ScholarshipRow, ScrapRow, VirtualStudentRow,
)
from app.models import HistoryRow, Issuer, Scholarship, VirtualStudent

log = logging.getLogger("ssa.repository")

SOURCE_ORDER = {"internal": 0, "external": 1}


# ---------- 읽기 ----------

def read_scholarships(engine: Engine) -> list[Scholarship]:
    with Session(engine) as db:
        rows = db.scalars(select(ScholarshipRow)).all()
        items = [Scholarship.model_validate(r.data) for r in rows]
        seeded = {s.id for s in items}
        manual = [_manual(r) for r in db.scalars(select(ManualScholarshipRow)).all() if r.id not in seeded]
        items += [s for s in manual if s is not None]
    return sorted(items, key=lambda s: (SOURCE_ORDER.get(s.source, 9), s.id))


def read_scholarship(engine: Engine, scholarship_id: str) -> Scholarship | None:
    with Session(engine) as db:
        row = db.get(ScholarshipRow, scholarship_id)
        if row:
            return Scholarship.model_validate(row.data)
        manual = db.get(ManualScholarshipRow, scholarship_id)
        return _manual(manual) if manual else None


def _manual(row: ManualScholarshipRow) -> Scholarship | None:
    try:
        return Scholarship.model_validate(row.data)
    except ValidationError:
        log.exception("%s: 직접 등록한 공고를 읽지 못해 건너뛰었어요", row.id)
        return None


def read_issuers(engine: Engine) -> dict[str, Issuer]:
    with Session(engine) as db:
        rows = db.scalars(select(IssuerRow).order_by(IssuerRow.id)).all()
        return {r.id: Issuer(id=r.id, document=r.document, where=r.where, how=r.how, url=r.url, lead_days=r.lead_days) for r in rows}


def read_history(engine: Engine) -> list[HistoryRow]:
    with Session(engine) as db:
        rows = db.scalars(select(HistoryTableRow).order_by(HistoryTableRow.pk)).all()
        return [
            HistoryRow(group_id=r.group_id, name=r.name, source=r.source, posted_at=r.posted_at,
                       recruit_start=r.recruit_start, recruit_end=r.recruit_end, source_url=r.source_url)
            for r in rows
        ]


def read_students(engine: Engine) -> list[VirtualStudent]:
    with Session(engine) as db:
        rows = db.scalars(select(VirtualStudentRow).order_by(VirtualStudentRow.id)).all()
        return [VirtualStudent.model_validate(r.profile) for r in rows]


def read_student(engine: Engine, student_id: str) -> VirtualStudent | None:
    with Session(engine) as db:
        row = db.get(VirtualStudentRow, student_id)
        return VirtualStudent.model_validate(row.profile) if row else None


# ---------- 쓰기 (시드) ----------

def replace_all(
    engine: Engine,
    scholarships: list[Scholarship],
    issuers: list[Issuer],
    history: list[HistoryRow],
    students: list[VirtualStudent],
) -> None:
    Base.metadata.create_all(engine)
    ensure_columns(engine)
    with Session(engine) as db, db.begin():
        deleted = set(db.scalars(select(DeletedScholarshipRow.id)).all())
        for table in (ScholarshipRow, IssuerRow, HistoryTableRow, VirtualStudentRow):
            db.execute(delete(table))
        db.add_all(
            ScholarshipRow(
                id=s.id, source=s.source, name=s.name, group_id=s.group_id, category=s.category,
                deadline_school=s.deadlines.school, deadline_foundation=s.deadlines.foundation,
                review_status=s.review.status, data=s.model_dump(mode="json"),
            )
            for s in scholarships
            if s.id not in deleted
        )
        db.add_all(
            IssuerRow(id=i.id, document=i.document, where=i.where, how=i.how, url=i.url, lead_days=i.lead_days)
            for i in issuers
        )
        db.add_all(
            HistoryTableRow(
                group_id=h.group_id, name=h.name, source=h.source,
                posted_at=h.posted_at.isoformat() if h.posted_at else None,
                recruit_start=h.recruit_start.isoformat() if h.recruit_start else None,
                recruit_end=h.recruit_end.isoformat() if h.recruit_end else None,
                source_url=h.source_url,
            )
            for h in history
        )
        db.add_all(VirtualStudentRow(id=s.student_id, profile=s.model_dump(mode="json")) for s in students)


# ---------- 스크랩 (시드가 건드리지 않는 테이블) ----------

def read_scraps(engine: Engine, student_id: str) -> list[tuple[str, str, bool]]:
    """(공고 id, 저장 시각, 마감 알림 켜짐) 최근 저장순. 시각이 같으면 공고 id 순."""
    with Session(engine) as db:
        rows = db.scalars(select(ScrapRow).where(ScrapRow.student_id == student_id)).all()
        triples = [(r.scholarship_id, r.created_at, bool(r.alert_enabled)) for r in rows]
    triples.sort(key=lambda p: p[0])
    triples.sort(key=lambda p: p[1], reverse=True)  # 안정 정렬이라 같은 시각은 공고 id 순이 유지된다
    return triples


def read_scrapers(engine: Engine, scholarship_id: str) -> list[str]:
    """그 공고를 관심 공고에 둔 학생과 지원 준비 중인 학생의 id (변경 알림 대상)."""
    with Session(engine) as db:
        saved = db.scalars(select(ScrapRow.student_id).where(ScrapRow.scholarship_id == scholarship_id)).all()
        applying = db.scalars(select(ApplicationRow.student_id).where(
            ApplicationRow.scholarship_id == scholarship_id, ApplicationRow.status == "applying"
        )).all()
        return sorted(set(saved) | set(applying))


def add_scrap(
    engine: Engine, student_id: str, scholarship_id: str, created_at: str, alert_enabled: bool | None = None
) -> tuple[str, bool]:
    """저장하고 (저장 시각, 마감 알림 켜짐)을 돌려준다.

    이미 있으면 처음 저장한 시각을 그대로 두고, alert_enabled를 주었을 때만 알림 설정을 바꾼다 (None이면 유지).
    새로 저장할 때 alert_enabled를 주지 않으면 꺼짐이다.
    """
    with Session(engine) as db:
        existing = db.get(ScrapRow, (student_id, scholarship_id))
        if existing:
            if alert_enabled is not None and bool(existing.alert_enabled) != alert_enabled:
                existing.alert_enabled = alert_enabled
                db.commit()
            return existing.created_at, bool(existing.alert_enabled)
        try:
            db.add(ScrapRow(student_id=student_id, scholarship_id=scholarship_id, created_at=created_at,
                            alert_enabled=bool(alert_enabled)))
            db.commit()
            return created_at, bool(alert_enabled)
        except IntegrityError:  # 동시에 같은 요청이 들어온 경우
            db.rollback()
            existing = db.get(ScrapRow, (student_id, scholarship_id))
            return (existing.created_at, bool(existing.alert_enabled)) if existing else (created_at, bool(alert_enabled))


def remove_scrap(engine: Engine, student_id: str, scholarship_id: str) -> None:
    with Session(engine) as db, db.begin():
        db.execute(delete(ScrapRow).where(ScrapRow.student_id == student_id, ScrapRow.scholarship_id == scholarship_id))


# ---------- 나의 장학금: 지원중·수혜 여부 (시드가 건드리지 않는 테이블) ----------

# 수혜 여부 확인 알림의 change_id는 -(AWARD_CHECK_OFFSET + 지원 id)로 둔다.
# 변경 알림(양수)·마감 알림(-(알림 기록 id))과 겹치지 않고 (학생, change_id) 유일 키를 지킨다.
AWARD_CHECK_OFFSET = 1_000_000_000


def award_check_change_id(application_id: int) -> int:
    return -(AWARD_CHECK_OFFSET + application_id)


def _application_dict(r: ApplicationRow) -> dict:
    return {
        "id": r.id, "student_id": r.student_id, "scholarship_id": r.scholarship_id, "status": r.status,
        "alert_enabled": bool(r.alert_enabled), "from_scrap": bool(r.from_scrap), "applied_at": r.applied_at,
        "result_at": r.result_at, "amount": r.amount, "asked_at": r.asked_at,
    }


def _get_application(db: Session, student_id: str, scholarship_id: str) -> ApplicationRow | None:
    return db.scalar(select(ApplicationRow).where(
        ApplicationRow.student_id == student_id, ApplicationRow.scholarship_id == scholarship_id
    ))


def read_applications(engine: Engine, student_id: str) -> list[dict]:
    """그 학생의 지원 목록. 최근 지원한 순서, 시각이 같으면 공고 id 순."""
    with Session(engine) as db:
        rows = [_application_dict(r) for r in db.scalars(
            select(ApplicationRow).where(ApplicationRow.student_id == student_id)
        ).all()]
    rows.sort(key=lambda r: r["scholarship_id"])
    rows.sort(key=lambda r: r["applied_at"], reverse=True)
    return rows


def read_application(engine: Engine, student_id: str, scholarship_id: str) -> dict | None:
    with Session(engine) as db:
        row = _get_application(db, student_id, scholarship_id)
        return _application_dict(row) if row else None


def start_application(engine: Engine, student_id: str, scholarship_id: str, now: str) -> dict:
    """지원을 시작한다 (지원 준비 중). 이미 있으면 그대로 돌려준다.

    관심 공고에 있던 공고면 관심 공고에서 빼고, 되돌릴 수 있게 저장 시각·알림 설정을 함께 남긴다.
    마감 알림은 켜진 상태로 시작한다. 한 트랜잭션이라 관심 공고에서만 빠지고 지원이 안 생기는 일은 없다.
    """
    with Session(engine) as db:
        existing = _get_application(db, student_id, scholarship_id)
        if existing:
            return _application_dict(existing)
        scrap = db.get(ScrapRow, (student_id, scholarship_id))
        row = ApplicationRow(
            student_id=student_id, scholarship_id=scholarship_id, status="applying", alert_enabled=True,
            from_scrap=scrap is not None, scrap_created_at=scrap.created_at if scrap else None,
            scrap_alert=bool(scrap.alert_enabled) if scrap else False, applied_at=now,
        )
        try:
            db.add(row)
            if scrap is not None:
                db.delete(scrap)
            db.commit()
            return _application_dict(row)
        except IntegrityError:  # 동시에 같은 요청이 들어온 경우
            db.rollback()
            existing = _get_application(db, student_id, scholarship_id)
            if existing is None:
                raise
            return _application_dict(existing)


def _mark_award_check_read(db: Session, student_id: str, application_id: int, now: str) -> None:
    db.execute(update(NotificationRow).where(
        NotificationRow.student_id == student_id,
        NotificationRow.change_id == award_check_change_id(application_id),
        NotificationRow.read_at.is_(None),
    ).values(read_at=now))


def cancel_application(engine: Engine, student_id: str, scholarship_id: str, now: str) -> bool:
    """지원을 취소한다. 관심 공고에서 옮겨 온 공고면 관심 공고로 되돌리고 True. 없으면 아무것도 하지 않는다."""
    with Session(engine) as db, db.begin():
        row = _get_application(db, student_id, scholarship_id)
        if row is None:
            return False
        restored = False
        if row.from_scrap and db.get(ScrapRow, (student_id, scholarship_id)) is None:
            db.add(ScrapRow(student_id=student_id, scholarship_id=scholarship_id,
                            created_at=row.scrap_created_at or now, alert_enabled=bool(row.scrap_alert)))
            restored = True
        _mark_award_check_read(db, student_id, row.id, now)
        db.delete(row)
        return restored


def update_application(
    engine: Engine, student_id: str, scholarship_id: str, now: str, *,
    alert_enabled: bool | None = None, status: str | None = None, amount: int | None = None,
) -> dict | None:
    """마감 알림 설정이나 결과(수혜 여부·금액)를 바꾼다. 지원이 없으면 None.

    status를 applying으로 되돌리면 결과 시각과 금액을 지운다. 결과를 입력하면 수혜 여부 확인 알림은 읽음으로 바꾼다.
    """
    with Session(engine) as db, db.begin():
        row = _get_application(db, student_id, scholarship_id)
        if row is None:
            return None
        if alert_enabled is not None:
            row.alert_enabled = alert_enabled
        if status is not None:
            row.status = status
            if status == "applying":
                row.result_at, row.amount = None, None
            else:
                row.result_at = now
                row.amount = amount if status == "awarded" else None
                _mark_award_check_read(db, student_id, row.id, now)
        db.flush()
        return _application_dict(row)


def read_award_ask_targets(engine: Engine, student_id: str) -> list[dict]:
    """아직 수혜 여부를 묻지 않은 지원 준비 중 공고."""
    with Session(engine) as db:
        rows = db.scalars(select(ApplicationRow).where(
            ApplicationRow.student_id == student_id, ApplicationRow.status == "applying",
            ApplicationRow.asked_at.is_(None),
        )).all()
        return sorted((_application_dict(r) for r in rows), key=lambda r: r["id"])


def create_award_check(engine: Engine, application_id: int, notification: dict, now: str) -> bool:
    """수혜 여부 확인 알림을 만들고 물어본 시각을 남긴다 (한 트랜잭션). 이미 물어봤으면 아무것도 하지 않고 False."""
    with Session(engine) as db:
        try:
            row = db.get(ApplicationRow, application_id)
            if row is None or row.asked_at is not None or row.status != "applying":
                return False
            row.asked_at = now
            db.add(NotificationRow(**{**notification, "change_id": award_check_change_id(application_id)}))
            db.commit()
            return True
        except IntegrityError:
            db.rollback()
            return False


def reset_demo_state(
    engine: Engine, student_id: str, scholarship_id: str, now: str, awarded: list[dict] | None = None,
) -> dict[str, int]:
    """시연 직전 초기화 (한 트랜잭션): 학생 활동 기록을 비우고, 시연 학생에게 지원 준비 중 1건을 넣는다.

    비우는 것: 지원·수혜 기록, 관심 공고, 알림함, 마감 알림 기록. 공고·관리자 수정·동의·프로필 입력은 그대로 둔다.
    awarded: 다른 학생들이 '나의 장학금'에서 수혜 확정을 입력해 둔 기록
        [{"student_id", "scholarship_id", "amount", "applied_at", "result_at"}]
    """
    with Session(engine) as db, db.begin():
        counts = {
            name: db.execute(delete(table)).rowcount or 0
            for name, table in (
                ("applications", ApplicationRow), ("scraps", ScrapRow),
                ("notifications", NotificationRow), ("deadline_alerts", DeadlineAlertRow),
            )
        }
        db.add(ApplicationRow(student_id=student_id, scholarship_id=scholarship_id, status="applying",
                              alert_enabled=True, from_scrap=False, applied_at=now))
        for item in awarded or []:
            db.add(ApplicationRow(student_id=item["student_id"], scholarship_id=item["scholarship_id"], status="awarded",
                                  alert_enabled=False, from_scrap=False, applied_at=item["applied_at"],
                                  result_at=item["result_at"], amount=item["amount"], asked_at=item["result_at"]))
    return counts


def replace_admin_history(engine: Engine, records: list[dict]) -> int:
    """(시연 초기화) 공고별 관리자 검수 상태와 수정 내역을 통째로 바꾼다 (한 트랜잭션). 넣은 내역 줄 수를 돌려준다.

    records: [{"scholarship_id", "state", "last_verified_at", "changed_at", "entries": [{"at", "by", "action", "note", "changes"}]}]
    여기 없는 공고(관리자가 직접 등록한 공고 등)의 기록은 그대로 둔다.
    """
    ids = [r["scholarship_id"] for r in records]
    with Session(engine) as db, db.begin():
        for table in (ScholarshipEditRow, ScholarshipChangeRow, NotificationJobRow):
            db.execute(delete(table).where(table.scholarship_id.in_(ids)))
        count = 0
        for r in records:
            db.add(ScholarshipEditRow(
                scholarship_id=r["scholarship_id"], state=r["state"], approved=None, draft=None,
                last_verified_at=r["last_verified_at"], changed_at=r["changed_at"],
            ))
            for e in r["entries"]:
                db.add(ScholarshipChangeRow(
                    scholarship_id=r["scholarship_id"], at=e["at"], by=e["by"], action=e["action"],
                    note=e.get("note"), changes=e["changes"],
                ))
                count += 1
    return count


def read_awarded(engine: Engine, scholarship_id: str) -> list[tuple[str, int | None]]:
    """그 공고에 수혜 확정을 입력한 (학생 id, 금액). 학생 id 순."""
    with Session(engine) as db:
        rows = db.execute(select(ApplicationRow.student_id, ApplicationRow.amount).where(
            ApplicationRow.scholarship_id == scholarship_id, ApplicationRow.status == "awarded"
        )).all()
        return sorted((s, a) for s, a in rows)


# ---------- 개인정보 활용 동의·SSA 직접 입력 프로필 (시드가 건드리지 않는 테이블) ----------

def read_consent(engine: Engine, student_id: str) -> dict | None:
    with Session(engine) as db:
        row = db.get(ConsentRow, student_id)
        if row is None:
            return None
        return {"terms_version": row.terms_version, "purposes": list(row.purposes), "consented_at": row.consented_at}


def save_consent(engine: Engine, student_id: str, terms_version: str, purposes: list[str], now: str) -> None:
    """동의 기록을 저장한다. 이미 있으면 새 약관 버전·시각으로 바꾼다."""
    with Session(engine) as db, db.begin():
        row = db.get(ConsentRow, student_id)
        if row:
            row.terms_version, row.purposes, row.consented_at = terms_version, list(purposes), now
        else:
            db.add(ConsentRow(student_id=student_id, terms_version=terms_version, purposes=list(purposes), consented_at=now))


def read_profile_edit(engine: Engine, student_id: str) -> tuple[dict, str] | None:
    """(항목 → 값, 수정 시각). 직접 입력한 적이 없으면 None."""
    with Session(engine) as db:
        row = db.get(ProfileEditRow, student_id)
        return (dict(row.fields), row.updated_at) if row else None


def save_profile_edit(engine: Engine, student_id: str, fields: dict, now: str) -> None:
    """직접 입력 항목 전체를 바꿔 저장한다 (합치기는 서비스가 한다)."""
    with Session(engine) as db, db.begin():
        row = db.get(ProfileEditRow, student_id)
        if row:
            row.fields, row.updated_at = dict(fields), now
        else:
            db.add(ProfileEditRow(student_id=student_id, fields=dict(fields), updated_at=now))


def read_condition_checks(engine: Engine, student_id: str) -> dict | None:
    """공고 ID → {조건 키: met|unmet}. 확인한 적이 없으면 None."""
    with Session(engine) as db:
        row = db.get(ConditionCheckRow, student_id)
        return dict(row.checks) if row else None


def save_condition_checks(engine: Engine, student_id: str, checks: dict, now: str) -> None:
    """학생의 확인 결과 전체를 바꿔 저장한다 (합치기는 서비스가 한다)."""
    with Session(engine) as db, db.begin():
        row = db.get(ConditionCheckRow, student_id)
        if row:
            row.checks, row.updated_at = dict(checks), now
        else:
            db.add(ConditionCheckRow(student_id=student_id, checks=dict(checks), updated_at=now))


# ---------- 프로필 자료: 마스터 자소서·이력 자료 (시드가 건드리지 않는 테이블) ----------

def read_master_essays(engine: Engine, student_id: str) -> dict[str, tuple[str, str]]:
    """항목 id → (글, 수정 시각)."""
    with Session(engine) as db:
        rows = db.scalars(select(MasterEssayRow).where(MasterEssayRow.student_id == student_id)).all()
        return {r.item_id: (r.text, r.updated_at) for r in rows}


def save_master_essay(engine: Engine, student_id: str, item_id: str, text: str, now: str) -> str | None:
    """항목 하나를 저장하고 수정 시각을 돌려준다. 빈 글이면 지우고 None."""
    with Session(engine) as db, db.begin():
        row = db.get(MasterEssayRow, (student_id, item_id))
        if not text:
            if row:
                db.delete(row)
            return None
        if row:
            row.text, row.updated_at = text, now
        else:
            db.add(MasterEssayRow(student_id=student_id, item_id=item_id, text=text, updated_at=now))
        return now


def read_experience_files(engine: Engine, student_id: str) -> list[dict]:
    """올린 순서(오래된 것부터)."""
    with Session(engine) as db:
        rows = db.scalars(
            select(ExperienceFileRow).where(ExperienceFileRow.student_id == student_id).order_by(ExperienceFileRow.id)
        ).all()
        return [_experience_dict(r) for r in rows]


def _experience_dict(row: ExperienceFileRow) -> dict:
    return {"id": row.id, "name": row.name, "kind": row.kind, "text": row.text, "updated_at": row.updated_at}


def add_experience_file(engine: Engine, student_id: str, name: str, kind: str, text: str, now: str, max_files: int) -> dict | None:
    """저장하고 항목을 돌려준다. 이미 max_files개면 None (같은 트랜잭션에서 세어서 동시에 올려도 넘지 않는다)."""
    with Session(engine) as db, db.begin():
        count = db.scalar(select(func.count()).select_from(ExperienceFileRow).where(ExperienceFileRow.student_id == student_id))
        if (count or 0) >= max_files:
            return None
        row = ExperienceFileRow(student_id=student_id, name=name, kind=kind, text=text, created_at=now, updated_at=now)
        db.add(row)
        db.flush()
        return _experience_dict(row)


def update_experience_file(engine: Engine, student_id: str, file_id: int, name: str | None, text: str | None, now: str) -> dict | None:
    """이름·글을 바꾼다 (None은 그대로). 본인 것이 아니거나 없으면 None."""
    with Session(engine) as db, db.begin():
        row = db.get(ExperienceFileRow, file_id)
        if row is None or row.student_id != student_id:
            return None
        if name is not None:
            row.name = name
        if text is not None:
            row.text = text
        row.updated_at = now
        return _experience_dict(row)


def remove_experience_file(engine: Engine, student_id: str, file_id: int) -> None:
    with Session(engine) as db, db.begin():
        db.execute(delete(ExperienceFileRow).where(ExperienceFileRow.id == file_id, ExperienceFileRow.student_id == student_id))


# ---------- 관리자 검수·수정 (시드가 건드리지 않는 테이블) ----------

def read_edits(engine: Engine) -> dict[str, dict]:
    """공고 id → 검수 상태(dict). 이력은 포함하지 않는다."""
    with Session(engine) as db:
        rows = db.scalars(select(ScholarshipEditRow)).all()
        return {r.scholarship_id: _edit_dict(r) for r in rows}


def read_edit(engine: Engine, scholarship_id: str) -> dict | None:
    with Session(engine) as db:
        row = db.get(ScholarshipEditRow, scholarship_id)
        return _edit_dict(row) if row else None


def _edit_dict(row: ScholarshipEditRow) -> dict:
    return {
        "state": row.state, "approved": row.approved, "draft": row.draft,
        "last_verified_at": row.last_verified_at, "changed_at": row.changed_at,
    }


def read_saved_times(engine: Engine) -> dict[str, str]:
    with Session(engine) as db:
        rows = db.execute(
            select(ScholarshipChangeRow.scholarship_id, func.max(ScholarshipChangeRow.at))
            .where(ScholarshipChangeRow.action.in_(("edit", "register")))
            .group_by(ScholarshipChangeRow.scholarship_id)
        ).all()
        return {scholarship_id: at for scholarship_id, at in rows}


def read_changes(engine: Engine, scholarship_id: str, limit: int = 200) -> list[dict]:
    """작업 이력, 최근 것이 먼저."""
    with Session(engine) as db:
        rows = db.scalars(
            select(ScholarshipChangeRow)
            .where(ScholarshipChangeRow.scholarship_id == scholarship_id)
            .order_by(ScholarshipChangeRow.id.desc())
            .limit(limit)
        ).all()
        return [
            {"id": r.id, "at": r.at, "by": r.by, "action": r.action, "note": r.note, "changes": r.changes}
            for r in rows
        ]


def save_edit(engine: Engine, scholarship_id: str, record: dict, change: dict, job: dict | None = None) -> int:
    """검수 상태를 저장하고 이력 한 줄을 남긴다 (한 트랜잭션). 이력 id를 돌려준다.

    job이 있으면 알림 작업(notification_jobs)을 **같은 트랜잭션**에 저장한다: 승인이 저장됐으면 알림 작업도 있고,
    작업 저장이 실패하면 승인도 되돌아간다.
    """
    with Session(engine) as db, db.begin():
        row = db.get(ScholarshipEditRow, scholarship_id)
        if row is None:
            row = ScholarshipEditRow(scholarship_id=scholarship_id, state=record["state"])
            db.add(row)
        row.state = record["state"]
        row.approved = record["approved"]
        row.draft = record["draft"]
        row.last_verified_at = record["last_verified_at"]
        row.changed_at = record["changed_at"]
        entry = ScholarshipChangeRow(
            scholarship_id=scholarship_id, at=change["at"], by=change["by"], action=change["action"],
            note=change.get("note"), changes=change["changes"],
        )
        db.add(entry)
        db.flush()  # 이력 id가 필요하다
        if job is not None:
            db.add(NotificationJobRow(
                change_id=entry.id, scholarship_id=scholarship_id, payload=job, status="pending",
                attempts=0, created_at=change["at"],
            ))
        return entry.id


# ---------- 알림 작업 (승인과 같은 트랜잭션에서 저장, 실패하면 남겨 두었다가 다시 시도) ----------

def read_pending_jobs(engine: Engine, limit: int = 20) -> list[dict]:
    with Session(engine) as db:
        rows = db.scalars(
            select(NotificationJobRow).where(NotificationJobRow.status == "pending")
            .order_by(NotificationJobRow.change_id).limit(limit)
        ).all()
        return [
            {"change_id": r.change_id, "scholarship_id": r.scholarship_id, "payload": r.payload, "attempts": r.attempts}
            for r in rows
        ]


def count_jobs(engine: Engine) -> dict[str, int]:
    with Session(engine) as db:
        counts = dict(db.execute(select(NotificationJobRow.status, func.count()).group_by(NotificationJobRow.status)).all())
    return {"pending": counts.get("pending", 0), "failed": counts.get("failed", 0)}


def mark_job_done(engine: Engine, change_id: int, now: str) -> None:
    with Session(engine) as db, db.begin():
        db.execute(update(NotificationJobRow).where(NotificationJobRow.change_id == change_id)
                   .values(status="done", done_at=now, last_error=None))


def mark_job_error(engine: Engine, change_id: int, error: str, max_attempts: int) -> None:
    """실패를 기록한다. 시도 횟수가 max_attempts에 닿으면 failed로 바꾼다."""
    with Session(engine) as db, db.begin():
        row = db.get(NotificationJobRow, change_id)
        if row is None:
            return
        row.attempts = (row.attempts or 0) + 1
        row.last_error = error[:300]
        if row.attempts >= max_attempts:
            row.status = "failed"


def reset_failed_jobs(engine: Engine) -> int:
    """failed 작업을 다시 pending으로 (관리자가 다시 시도). 바꾼 개수."""
    with Session(engine) as db, db.begin():
        result = db.execute(update(NotificationJobRow).where(NotificationJobRow.status == "failed")
                            .values(status="pending", attempts=0))
        return result.rowcount or 0


# ---------- 알림함 ----------

def insert_notification(engine: Engine, row: dict) -> bool:
    """알림 한 건을 저장한다. 같은 (학생, 변경)의 알림이 이미 있으면 저장하지 않고 False."""
    with Session(engine) as db:
        try:
            db.add(NotificationRow(**row))
            db.commit()
            return True
        except IntegrityError:
            db.rollback()
            return False


def trim_notifications(engine: Engine, student_id: str, keep: int) -> None:
    """학생당 최근 keep건만 남기고 오래된 알림을 지운다."""
    with Session(engine) as db, db.begin():
        ids = db.scalars(
            select(NotificationRow.id).where(NotificationRow.student_id == student_id)
            .order_by(NotificationRow.id.desc()).offset(keep)
        ).all()
        if ids:
            db.execute(delete(NotificationRow).where(NotificationRow.id.in_(ids)))


def _notification_dict(r: NotificationRow) -> dict:
    return {
        "id": r.id, "kind": r.kind, "scholarship_id": r.scholarship_id, "title": r.title, "body": r.body,
        "created_at": r.created_at, "read_at": r.read_at, "data": r.data,
    }


def read_notifications(engine: Engine, student_id: str, unread_only: bool, limit: int) -> list[dict]:
    """최근 것이 먼저."""
    with Session(engine) as db:
        query = select(NotificationRow).where(NotificationRow.student_id == student_id)
        if unread_only:
            query = query.where(NotificationRow.read_at.is_(None))
        rows = db.scalars(query.order_by(NotificationRow.id.desc()).limit(limit)).all()
        return [_notification_dict(r) for r in rows]


def count_unread(engine: Engine, student_id: str) -> int:
    with Session(engine) as db:
        return db.scalar(
            select(func.count()).select_from(NotificationRow)
            .where(NotificationRow.student_id == student_id, NotificationRow.read_at.is_(None))
        ) or 0


def mark_notifications_read(engine: Engine, student_id: str, ids: list[int] | None, now: str) -> None:
    """ids가 None이면 그 학생의 안 읽은 알림 전부. 다른 학생의 알림 id는 무시한다. 이미 읽은 것은 시각을 유지한다."""
    with Session(engine) as db, db.begin():
        query = update(NotificationRow).where(
            NotificationRow.student_id == student_id, NotificationRow.read_at.is_(None)
        )
        if ids is not None:
            query = query.where(NotificationRow.id.in_(ids))
        db.execute(query.values(read_at=now))


# ---------- 마감 알림 (스크랩 중 알림을 켠 것) ----------

def read_alert_scraps(engine: Engine, student_id: str | None = None) -> list[tuple[str, str]]:
    """마감 알림을 켠 (학생 id, 공고 id): 관심 공고와 지원 준비 중인 공고(나의 장학금). student_id를 주면 그 학생 것만."""
    with Session(engine) as db:
        query = select(ScrapRow.student_id, ScrapRow.scholarship_id).where(ScrapRow.alert_enabled.is_(True))
        applying = select(ApplicationRow.student_id, ApplicationRow.scholarship_id).where(
            ApplicationRow.alert_enabled.is_(True), ApplicationRow.status == "applying"
        )
        if student_id is not None:
            query = query.where(ScrapRow.student_id == student_id)
            applying = applying.where(ApplicationRow.student_id == student_id)
        return sorted({(s, c) for s, c in db.execute(query).all()} | {(s, c) for s, c in db.execute(applying).all()})


def create_deadline_alert(engine: Engine, alert: dict, notification: dict) -> int | None:
    """마감 알림 기록과 알림함 알림을 한 트랜잭션에 만든다. 이미 있으면 아무것도 만들지 않고 None.

    알림함 알림의 change_id는 -(알림 기록 id)로 둔다 (변경 알림의 change_id와 겹치지 않고, (학생, change_id) 유일 키를 지킨다).
    """
    with Session(engine) as db:
        try:
            row = DeadlineAlertRow(**alert)
            db.add(row)
            db.flush()
            db.add(NotificationRow(**{**notification, "change_id": -row.id}))
            db.commit()
            return row.id
        except IntegrityError:
            db.rollback()
            return None


def _alert_dict(r: DeadlineAlertRow) -> dict:
    return {
        "id": r.id, "student_id": r.student_id, "scholarship_id": r.scholarship_id, "deadline": r.deadline,
        "deadline_kind": r.deadline_kind, "stage": r.stage, "created_at": r.created_at, "mail_status": r.mail_status,
        "mail_attempts": r.mail_attempts, "mail_error": r.mail_error, "mail_sent_at": r.mail_sent_at,
    }


def read_mail_queue(engine: Engine, max_attempts: int, limit: int) -> list[dict]:
    """보낼 차례(pending)이거나 실패했지만 시도 횟수가 남은(failed) 메일. 오래된 것부터."""
    with Session(engine) as db:
        rows = db.scalars(
            select(DeadlineAlertRow)
            .where(DeadlineAlertRow.mail_status.in_(("pending", "failed")), DeadlineAlertRow.mail_attempts < max_attempts)
            .order_by(DeadlineAlertRow.id).limit(limit)
        ).all()
        return [_alert_dict(r) for r in rows]


def update_alert_mail(
    engine: Engine, alert_id: int, status: str, error: str | None = None, sent_at: str | None = None, attempt: bool = False
) -> None:
    with Session(engine) as db, db.begin():
        row = db.get(DeadlineAlertRow, alert_id)
        if row is None:
            return
        row.mail_status = status
        row.mail_error = error[:300] if error else None
        if sent_at:
            row.mail_sent_at = sent_at
        if attempt:
            row.mail_attempts = (row.mail_attempts or 0) + 1


def count_alerts(engine: Engine) -> dict[str, int]:
    """메일 상태별 마감 알림 수."""
    with Session(engine) as db:
        counts = dict(db.execute(select(DeadlineAlertRow.mail_status, func.count()).group_by(DeadlineAlertRow.mail_status)).all())
    return {status: counts.get(status, 0) for status in ("pending", "sent", "failed", "skipped")}


def read_alerts(engine: Engine, student_id: str | None = None, limit: int = 200) -> list[dict]:
    with Session(engine) as db:
        query = select(DeadlineAlertRow)
        if student_id is not None:
            query = query.where(DeadlineAlertRow.student_id == student_id)
        return [_alert_dict(r) for r in db.scalars(query.order_by(DeadlineAlertRow.id.desc()).limit(limit)).all()]


def read_manual_ids(engine: Engine) -> set[str]:
    with Session(engine) as db:
        return set(db.scalars(select(ManualScholarshipRow.id)).all())


def read_all_scholarship_ids(engine: Engine) -> set[str]:
    with Session(engine) as db:
        tables = (ScholarshipRow, ManualScholarshipRow, DeletedScholarshipRow)
        return {scholarship_id for table in tables for scholarship_id in db.scalars(select(table.id))}


def insert_manual_scholarship(
    engine: Engine, scholarship: Scholarship, state: str, change: dict, files: list[tuple[str, bytes]],
) -> bool:
    with Session(engine) as db:
        try:
            db.add(ManualScholarshipRow(id=scholarship.id, data=scholarship.model_dump(mode="json", by_alias=True), created_at=change["at"]))
            db.flush()
        except IntegrityError:
            db.rollback()
            return False
        db.add(ScholarshipEditRow(
            scholarship_id=scholarship.id, state=state, approved=None, draft=None,
            last_verified_at=change["at"] if state == "approved" else None, changed_at=None,
        ))
        db.add(ScholarshipChangeRow(
            scholarship_id=scholarship.id, at=change["at"], by=change["by"], action=change["action"], note=None, changes=[],
        ))
        db.add_all(
            ScholarshipFileRow(scholarship_id=scholarship.id, name=name, size=len(data), data=data, created_at=change["at"])
            for name, data in files
        )
        db.commit()
        return True


def delete_scholarship(engine: Engine, scholarship_id: str, name: str, by: str, at: str) -> None:
    with Session(engine) as db, db.begin():
        db.merge(DeletedScholarshipRow(id=scholarship_id, name=name, by=by, at=at))
        for table in (ScholarshipRow, ManualScholarshipRow):
            db.execute(delete(table).where(table.id == scholarship_id))
        for table in (ScholarshipFileRow, ScholarshipEditRow, ScholarshipChangeRow, NotificationJobRow):
            db.execute(delete(table).where(table.scholarship_id == scholarship_id))


def list_files(engine: Engine, scholarship_id: str) -> list[dict]:
    with Session(engine) as db:
        rows = db.execute(
            select(ScholarshipFileRow.id, ScholarshipFileRow.name, ScholarshipFileRow.size)
            .where(ScholarshipFileRow.scholarship_id == scholarship_id).order_by(ScholarshipFileRow.id)
        ).all()
        return [{"id": r.id, "name": r.name, "size": r.size} for r in rows]


def read_file(engine: Engine, scholarship_id: str, name: str) -> bytes | None:
    with Session(engine) as db:
        return db.scalar(select(ScholarshipFileRow.data).where(
            ScholarshipFileRow.scholarship_id == scholarship_id, ScholarshipFileRow.name == name))


def add_files(engine: Engine, scholarship_id: str, files: list[tuple[str, bytes]], now: str) -> None:
    with Session(engine) as db, db.begin():
        db.add_all(
            ScholarshipFileRow(scholarship_id=scholarship_id, name=name, size=len(data), data=data, created_at=now)
            for name, data in files
        )


def replace_file(engine: Engine, scholarship_id: str, name: str, data: bytes, now: str) -> None:
    with Session(engine) as db, db.begin():
        db.execute(delete(ScholarshipFileRow).where(
            ScholarshipFileRow.scholarship_id == scholarship_id, ScholarshipFileRow.name == name))
        db.add(ScholarshipFileRow(scholarship_id=scholarship_id, name=name, size=len(data), data=data, created_at=now))


def remove_file(engine: Engine, scholarship_id: str, file_id: int) -> None:
    with Session(engine) as db, db.begin():
        db.execute(delete(ScholarshipFileRow).where(
            ScholarshipFileRow.id == file_id, ScholarshipFileRow.scholarship_id == scholarship_id))
