"""SQLAlchemy 테이블 정의

설계 문서 「공고 데이터 설계」 4장의 테이블. 정렬·거르기에 쓰는 값만 일반 열로 빼고,
공고·학생 전체는 JSON 열(Postgres에서는 JSONB)에 그대로 넣는다. 그래서 판정 코드는
파일에서 읽든 DB에서 읽든 같은 Pydantic 모델을 받는다.
llm_logs(③ 담당)는 여기에 없다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

Json = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    pass


class ScholarshipRow(Base):
    __tablename__ = "scholarships"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    source: Mapped[str] = mapped_column(String)
    name: Mapped[str] = mapped_column(String)
    group_id: Mapped[str] = mapped_column(String, index=True)
    category: Mapped[str] = mapped_column(String)
    deadline_school: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deadline_foundation: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_status: Mapped[str] = mapped_column(String)
    data: Mapped[dict] = mapped_column(Json)


class IssuerRow(Base):
    __tablename__ = "issuers"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    document: Mapped[str] = mapped_column(String)
    where: Mapped[str] = mapped_column("where", String)
    how: Mapped[str | None] = mapped_column(String, nullable=True)
    url: Mapped[str | None] = mapped_column(String, nullable=True)
    lead_days: Mapped[int] = mapped_column(Integer, default=0)


class HistoryTableRow(Base):
    __tablename__ = "history"

    pk: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)  # CSV 줄 순서
    group_id: Mapped[str] = mapped_column(String, index=True)
    name: Mapped[str] = mapped_column(String)
    source: Mapped[str] = mapped_column(String)
    posted_at: Mapped[str | None] = mapped_column(String, nullable=True)  # ISO 날짜 문자열
    recruit_start: Mapped[str | None] = mapped_column(String, nullable=True)
    recruit_end: Mapped[str | None] = mapped_column(String, nullable=True)
    source_url: Mapped[str | None] = mapped_column(String, nullable=True)


class VirtualStudentRow(Base):
    __tablename__ = "virtual_students"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    profile: Mapped[dict] = mapped_column(Json)


class ScrapRow(Base):
    """학생의 관심 공고. 학생·공고 테이블과 외래키를 걸지 않는다 (시드가 두 테이블을 지우고 다시 넣기 때문)."""

    __tablename__ = "scraps"

    student_id: Mapped[str] = mapped_column(String, primary_key=True)
    scholarship_id: Mapped[str] = mapped_column(String, primary_key=True)
    created_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)


class ScholarshipEditRow(Base):
    """관리자 검수·수정 상태. 시드가 지우지 않는다 (공고 테이블과 외래키 없음).

    state: pending(미검수) / approved(승인) / changed(승인 후 수정 중) / needs_check(확인 필요)
    approved: 학생에게 보이는 승인본(수정값, EditableFields JSON). null이면 기본 공고 그대로
    draft: 승인 전 수정본. null이면 수정 중인 내용 없음
    """

    __tablename__ = "scholarship_edits"

    scholarship_id: Mapped[str] = mapped_column(String, primary_key=True)
    state: Mapped[str] = mapped_column(String)
    approved: Mapped[dict | None] = mapped_column(Json, nullable=True)
    draft: Mapped[dict | None] = mapped_column(Json, nullable=True)
    last_verified_at: Mapped[str | None] = mapped_column(String, nullable=True)
    changed_at: Mapped[str | None] = mapped_column(String, nullable=True)


class ScholarshipChangeRow(Base):
    """관리자 작업 이력 (누가·언제·무엇을). 수정·승인·확인 필요 표시·수정 취소마다 한 줄."""

    __tablename__ = "scholarship_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    scholarship_id: Mapped[str] = mapped_column(String, index=True)
    at: Mapped[str] = mapped_column(String)
    by: Mapped[str] = mapped_column(String)
    action: Mapped[str] = mapped_column(String)
    note: Mapped[str | None] = mapped_column(String, nullable=True)
    changes: Mapped[list] = mapped_column(Json)
