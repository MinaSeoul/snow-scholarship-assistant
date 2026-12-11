"""SQLAlchemy 테이블 정의

설계 문서 「공고 데이터 설계」 4장의 테이블. 정렬·거르기에 쓰는 값만 일반 열로 빼고,
공고·학생 전체는 JSON 열(Postgres에서는 JSONB)에 그대로 넣는다. 그래서 판정 코드는
파일에서 읽든 DB에서 읽든 같은 Pydantic 모델을 받는다.
llm_logs(③ 담당)는 여기에 없다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Integer, LargeBinary, String, UniqueConstraint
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


class ManualScholarshipRow(Base):
    __tablename__ = "manual_scholarships"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    data: Mapped[dict] = mapped_column(Json)
    created_at: Mapped[str] = mapped_column(String)


class DeletedScholarshipRow(Base):
    __tablename__ = "deleted_scholarships"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    by: Mapped[str] = mapped_column(String)
    at: Mapped[str] = mapped_column(String)


class ScholarshipFileRow(Base):
    __tablename__ = "scholarship_files"
    __table_args__ = (UniqueConstraint("scholarship_id", "name", name="uq_scholarship_file_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    scholarship_id: Mapped[str] = mapped_column(String, index=True)
    name: Mapped[str] = mapped_column(String)
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[str] = mapped_column(String)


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
    # 마감 알림(D-7·D-1) 켜기. 기본 꺼짐. 기존 테이블에는 db/migrate.py가 열을 추가한다.
    alert_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")


class MasterEssayRow(Base):
    """학생이 프로필에 미리 써 둔 마스터 자소서. 항목(item_id)마다 한 줄이고, 시드가 지우지 않는다.

    항목 목록은 data/master_essay_template.json이 정한다 (여기서는 id만 저장). 빈 글은 저장하지 않는다.
    """

    __tablename__ = "master_essays"

    student_id: Mapped[str] = mapped_column(String, primary_key=True)
    item_id: Mapped[str] = mapped_column(String, primary_key=True)
    text: Mapped[str] = mapped_column(String)
    updated_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)


class ExperienceFileRow(Base):
    """학생이 프로필에 올려 둔 이력 자료. 파일 자체는 저장하지 않고 정리된 텍스트만 둔다. 시드가 지우지 않는다."""

    __tablename__ = "experience_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    name: Mapped[str] = mapped_column(String)  # 올린 파일 이름 또는 학생이 붙인 이름
    kind: Mapped[str] = mapped_column(String)  # xlsx, csv, md, txt, docx, pdf, text(직접 입력)
    text: Mapped[str] = mapped_column(String)
    created_at: Mapped[str] = mapped_column(String)
    updated_at: Mapped[str] = mapped_column(String)


class ConsentRow(Base):
    """개인정보 활용 동의 기록. 학생마다 한 줄이고, 시드가 지우지 않는다 (virtual_students와 따로 둔다).

    시드는 서버를 시작할 때마다 virtual_students를 비우고 다시 넣는다. 동의를 그 테이블에 두면 재시작마다
    초기화되므로 별도 테이블에 둔다. 약관 버전이 바뀌면 다시 동의를 받는다 (services/consent.py).
    """

    __tablename__ = "consents"

    student_id: Mapped[str] = mapped_column(String, primary_key=True)
    terms_version: Mapped[str] = mapped_column(String)
    purposes: Mapped[list] = mapped_column(Json)  # 동의한 수집 목적 (동의 당시 문구)
    consented_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)


class ProfileEditRow(Base):
    """학생이 SSA에서 직접 입력한 프로필 항목. 포털이 주지 않는 항목만 담는다. 시드가 지우지 않는다.

    fields: 항목 이름 → 값 (null은 "미입력"으로 되돌림). 포털 연동 항목은 저장하지 않는다 (services/profile_edits.py).
    """

    __tablename__ = "profile_edits"

    student_id: Mapped[str] = mapped_column(String, primary_key=True)
    fields: Mapped[dict] = mapped_column(Json)
    updated_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)


class ConditionCheckRow(Base):
    """학생이 "직접 확인" 조건을 원문을 보고 확인한 결과. 판정에 반영한다 (services/condition_checks.py). 시드가 지우지 않는다.

    checks: 공고 ID → {조건 키: "met" | "unmet"}. 조건 키는 판정 결과 check_items 문구(같은 문구가 또 나오면 "#2").
    """

    __tablename__ = "condition_checks"

    student_id: Mapped[str] = mapped_column(String, primary_key=True)
    checks: Mapped[dict] = mapped_column(Json)
    updated_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)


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


class NotificationRow(Base):
    """학생 알림함. 시드가 지우지 않는다 (학생·공고 테이블과 외래키 없음).

    같은 변경(change_id)에서 같은 학생에게는 한 번만 만든다 (재시도해도 중복이 생기지 않음).
    """

    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("student_id", "change_id", name="uq_notification_student_change"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    scholarship_id: Mapped[str] = mapped_column(String)
    change_id: Mapped[int] = mapped_column(Integer)  # scholarship_changes.id (승인 이력)
    kind: Mapped[str] = mapped_column(String)
    title: Mapped[str] = mapped_column(String)
    body: Mapped[str] = mapped_column(String)
    data: Mapped[dict] = mapped_column(Json)
    created_at: Mapped[str] = mapped_column(String)
    read_at: Mapped[str | None] = mapped_column(String, nullable=True)


class NotificationJobRow(Base):
    """알림을 만들 일. 승인과 같은 트랜잭션에서 저장하고, 처리에 실패하면 남겨 두었다가 다시 시도한다.

    status: pending(대기) / done(완료) / failed(5번 실패, 관리자가 다시 시도)
    payload: 승인 전·후 값(EditableFields)과 바뀐 항목
    """

    __tablename__ = "notification_jobs"

    change_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    scholarship_id: Mapped[str] = mapped_column(String)
    payload: Mapped[dict] = mapped_column(Json)
    status: Mapped[str] = mapped_column(String, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[str] = mapped_column(String)
    done_at: Mapped[str | None] = mapped_column(String, nullable=True)


class DeadlineAlertRow(Base):
    """마감 알림 발송 기록. 같은 (학생, 공고, 마감, 단계)에는 한 번만 만든다 (시드가 지우지 않음, 외래키 없음).

    stage: d7(마감 7일 이내) / d1(마감 1일 이내, 당일 포함)
    mail_status: pending(보낼 차례) / sent(보냄) / failed(실패, 다시 시도) / skipped(보내지 않음: 이메일 없음, 마감 지남 등)
    마감일이 바뀌면 deadline이 달라져서 새 알림이 생긴다.
    """

    __tablename__ = "deadline_alerts"
    __table_args__ = (
        UniqueConstraint("student_id", "scholarship_id", "deadline", "stage", name="uq_deadline_alert"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    scholarship_id: Mapped[str] = mapped_column(String)
    deadline: Mapped[str] = mapped_column(String)  # 마감 원본 표기
    deadline_kind: Mapped[str] = mapped_column(String)  # school / foundation
    stage: Mapped[str] = mapped_column(String)
    created_at: Mapped[str] = mapped_column(String)
    mail_status: Mapped[str] = mapped_column(String, index=True)
    mail_attempts: Mapped[int] = mapped_column(Integer, default=0)
    mail_error: Mapped[str | None] = mapped_column(String, nullable=True)
    mail_sent_at: Mapped[str | None] = mapped_column(String, nullable=True)


class ApplicationRow(Base):
    """나의 장학금: 학생이 지원하기로 한 공고와 결과(수혜 여부). 시드가 지우지 않는다 (외래키 없음).

    관심 공고(scraps)와 따로 둔다. 관심 공고에서 지원을 시작하면 그 공고는 관심 공고에서 빠지고 여기로 옮겨 온다
    (from_scrap = true). 지원을 취소하면 관심 공고로 돌아간다. 관심 공고를 거치지 않고 바로 지원할 수도 있다.

    status: applying(지원 준비 중) / awarded(수혜 확정) / not_awarded(선발되지 않음)
    asked_at: 수혜 여부를 묻는 알림을 알림함에 만든 시각 (한 번만 묻는다)
    수혜 확정(awarded)한 학생은 관리자 수혜 학생 CSV에 들어간다 (services/recipients.py).
    """

    __tablename__ = "applications"
    __table_args__ = (UniqueConstraint("student_id", "scholarship_id", name="uq_application_student_scholarship"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str] = mapped_column(String, index=True)
    scholarship_id: Mapped[str] = mapped_column(String, index=True)
    status: Mapped[str] = mapped_column(String)
    alert_enabled: Mapped[bool] = mapped_column(Boolean, default=True)  # 마감 알림(D-7·D-1). 지원을 시작하면 켜짐
    from_scrap: Mapped[bool] = mapped_column(Boolean, default=False)  # 관심 공고에서 옮겨 왔는지 (취소하면 되돌린다)
    scrap_created_at: Mapped[str | None] = mapped_column(String, nullable=True)  # 되돌릴 때 쓰는 관심 공고 저장 시각
    scrap_alert: Mapped[bool] = mapped_column(Boolean, default=False)  # 되돌릴 때 쓰는 관심 공고 알림 설정
    applied_at: Mapped[str] = mapped_column(String)  # ISO 시각 문자열(+09:00)
    result_at: Mapped[str | None] = mapped_column(String, nullable=True)  # 수혜 여부를 입력한 시각
    amount: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 수혜 금액(원). 학생이 적은 값, 모르면 null
    asked_at: Mapped[str | None] = mapped_column(String, nullable=True)
