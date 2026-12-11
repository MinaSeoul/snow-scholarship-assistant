"""/notifications (학생 알림함)

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다.
학생은 다른 API처럼 student_id 쿼리로 구분한다. DB가 없는 환경에서는 503.

담당: ① 백엔드·판정
"""
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services.applications import generate_award_checks
from app.services.dates import now_kst
from app.services.deadline_alerts import generate_for_student
from app.services.mock_portal import StudentDataError, get_student
from app.services.notifications import process_pending

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    id: int
    kind: str = Field(description="변경 알림: deadline_set / deadline_shortened / condition_changed / deadline_extended / info_changed. 마감 알림: deadline_d7 / deadline_d1. 수혜 여부 확인: award_check")
    scholarship_id: str
    title: str
    body: str = Field(description="화면에 그대로 보여 줄 문구 (줄바꿈 포함)")
    created_at: str = Field(description="ISO, +09:00")
    read_at: str | None
    data: dict[str, Any] = Field(description="kinds, changes(항목·이전·이후), status_before/after, label_before/after, status_changed")


class NotificationListResponse(BaseModel):
    student_id: str
    unread_count: int
    items: list[NotificationOut] = Field(description="최근 것이 먼저, 학생당 최근 100건까지만 보관")


class ReadRequest(BaseModel):
    student_id: str
    ids: list[int] = Field(default_factory=list, description="읽음으로 표시할 알림 id")
    all: bool = Field(default=False, description="true면 그 학생의 안 읽은 알림 전부")


class ReadResponse(BaseModel):
    unread_count: int


def _require_student(student_id: str) -> None:
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")


def _engine():
    engine = get_engine()
    if engine is None or not db_enabled():
        raise HTTPException(status_code=503, detail="알림함은 DB가 필요해요")
    return engine


@router.get("", response_model=NotificationListResponse)
def read_notifications(
    student_id: str, unread_only: bool = False, limit: int = Query(default=50, ge=1, le=100)
) -> NotificationListResponse:
    """내 알림함 (최근 것이 먼저). 지난번에 만들지 못한 알림이 있으면 이때 다시 시도한다."""
    _require_student(student_id)
    engine = _engine()
    process_pending()
    generate_for_student(student_id)  # 알림을 켠 관심 공고 중 지금 알릴 마감 알림을 만든다 (실패해도 조회는 계속)
    generate_award_checks(student_id)  # 지원 준비 중 공고 중 결과가 나왔을 시기인 것에 수혜 여부를 묻는다 (실패해도 계속)
    items = repository.read_notifications(engine, student_id, unread_only, limit)
    return NotificationListResponse(
        student_id=student_id,
        unread_count=repository.count_unread(engine, student_id),
        items=[NotificationOut(**item) for item in items],
    )


@router.post("/read", response_model=ReadResponse)
def mark_read(body: ReadRequest) -> ReadResponse:
    """읽음 표시. 이미 읽은 알림이나 다른 학생의 알림 id는 무시한다 (여러 번 보내도 같은 결과)."""
    _require_student(body.student_id)
    if not body.all and not body.ids:
        raise HTTPException(status_code=422, detail="ids 또는 all을 보내 주세요")
    engine = _engine()
    repository.mark_notifications_read(
        engine, body.student_id, None if body.all else body.ids, now_kst().isoformat(timespec="seconds")
    )
    return ReadResponse(unread_count=repository.count_unread(engine, body.student_id))
