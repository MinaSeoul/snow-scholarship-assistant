"""공고·발급처·이력·가상 학생을 돌려주는 함수 (DB에서 읽기, 파일에서 DB로 넣기)

서비스는 db_enabled()일 때만 여기서 읽고, 아니면 파일에서 읽는다 (각 services/*.py).
시드는 테이블을 비우고 파일의 내용을 전부 다시 넣는다. 한 트랜잭션이라 실패하면 이전 상태가 그대로 남는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

from sqlalchemy import Engine, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.tables import (
    Base, HistoryTableRow, IssuerRow, ScholarshipChangeRow, ScholarshipEditRow, ScholarshipRow, ScrapRow,
    VirtualStudentRow,
)
from app.models import HistoryRow, Issuer, Scholarship, VirtualStudent

SOURCE_ORDER = {"internal": 0, "external": 1}


# ---------- 읽기 ----------

def read_scholarships(engine: Engine) -> list[Scholarship]:
    with Session(engine) as db:
        rows = db.scalars(select(ScholarshipRow)).all()
        items = [Scholarship.model_validate(r.data) for r in rows]
    return sorted(items, key=lambda s: (SOURCE_ORDER.get(s.source, 9), s.id))


def read_scholarship(engine: Engine, scholarship_id: str) -> Scholarship | None:
    with Session(engine) as db:
        row = db.get(ScholarshipRow, scholarship_id)
        return Scholarship.model_validate(row.data) if row else None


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
    with Session(engine) as db, db.begin():
        for table in (ScholarshipRow, IssuerRow, HistoryTableRow, VirtualStudentRow):
            db.execute(delete(table))
        db.add_all(
            ScholarshipRow(
                id=s.id, source=s.source, name=s.name, group_id=s.group_id, category=s.category,
                deadline_school=s.deadlines.school, deadline_foundation=s.deadlines.foundation,
                review_status=s.review.status, data=s.model_dump(mode="json"),
            )
            for s in scholarships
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

def read_scraps(engine: Engine, student_id: str) -> list[tuple[str, str]]:
    """(공고 id, 저장 시각) 최근 저장순. 시각이 같으면 공고 id 순."""
    with Session(engine) as db:
        rows = db.scalars(select(ScrapRow).where(ScrapRow.student_id == student_id)).all()
        pairs = [(r.scholarship_id, r.created_at) for r in rows]
    pairs.sort(key=lambda p: p[0])
    pairs.sort(key=lambda p: p[1], reverse=True)  # 안정 정렬이라 같은 시각은 공고 id 순이 유지된다
    return pairs


def add_scrap(engine: Engine, student_id: str, scholarship_id: str, created_at: str) -> str:
    """저장하고 저장 시각을 돌려준다. 이미 있으면 처음 저장한 시각을 그대로 돌려준다."""
    with Session(engine) as db:
        existing = db.get(ScrapRow, (student_id, scholarship_id))
        if existing:
            return existing.created_at
        try:
            db.add(ScrapRow(student_id=student_id, scholarship_id=scholarship_id, created_at=created_at))
            db.commit()
            return created_at
        except IntegrityError:  # 동시에 같은 요청이 들어온 경우
            db.rollback()
            existing = db.get(ScrapRow, (student_id, scholarship_id))
            return existing.created_at if existing else created_at


def remove_scrap(engine: Engine, student_id: str, scholarship_id: str) -> None:
    with Session(engine) as db, db.begin():
        db.execute(delete(ScrapRow).where(ScrapRow.student_id == student_id, ScrapRow.scholarship_id == scholarship_id))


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


def save_edit(engine: Engine, scholarship_id: str, record: dict, change: dict) -> None:
    """검수 상태를 저장하고 이력 한 줄을 남긴다 (한 트랜잭션)."""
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
        db.add(ScholarshipChangeRow(
            scholarship_id=scholarship_id, at=change["at"], by=change["by"], action=change["action"],
            note=change.get("note"), changes=change["changes"],
        ))
