"""/admin (관리자 검수·수정)

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다.
로그인으로 받은 토큰을 `Authorization: Bearer <토큰>`으로 보내야 한다 (학생 API와 달리 인증이 필요하다).
DB가 없는 환경에서는 503.

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, Depends, Header, HTTPException, Path
from pydantic import BaseModel, Field

from app.models import Scholarship
from app.services import admin as admin_service
from app.services.admin import ADMIN_NAME, AdminRecord, AdminUnavailable
from app.services.admin_auth import AdminAuthDisabled, admin_id, check_login, issue_token, verify_token
from app.services.admin_edits import EditableFields, EditError
from app.services.notifications import process_pending
from app.services.scholarships import get_base_scholarship, load_base_scholarships

router = APIRouter(prefix="/admin", tags=["admin"])

_ID = Path(pattern=r"^[A-Za-z0-9_-]+$", max_length=64, description="공고 id")


class LoginRequest(BaseModel):
    admin_id: str
    password: str


class LoginResponse(BaseModel):
    token: str = Field(description="이후 요청의 Authorization: Bearer 값")
    admin_id: str
    name: str
    expires_at: int = Field(description="만료 시각 (epoch 초)")


class AdminListItem(BaseModel):
    scholarship_id: str
    name: str
    source: str
    state: str
    visible_to_students: bool = Field(description="학생 화면·판정·챗봇에 보이는가 (승인·변경됨이면 true)")
    has_draft: bool
    last_verified_at: str | None
    changed_at: str | None
    deadline_school: str | None
    deadline_foundation: str | None


class AdminListResponse(BaseModel):
    count: int
    counts: dict[str, int] = Field(description="상태별 개수 (pending·approved·changed·needs_check)")
    notification_jobs: dict[str, int] = Field(description="알림 작업 현황: pending(대기, 다시 시도 중), failed(5번 실패, 다시 시도 필요)")
    items: list[AdminListItem]


class RetryResponse(BaseModel):
    reset: int = Field(description="다시 대기로 돌린 실패 작업 수")
    done: int = Field(description="이번에 끝낸 작업 수")
    failed: int = Field(description="이번에도 실패한 작업 수")
    notifications: int = Field(description="새로 만든 알림 수")
    notification_jobs: dict[str, int]


class AdminDetail(BaseModel):
    scholarship: Scholarship = Field(description="기본 공고 (관리자 수정 전 값). 승인본은 record.approved")
    record: AdminRecord


class DraftResponse(AdminDetail):
    changed: bool = Field(description="바뀐 내용이 있어 저장했으면 true, 같은 내용이면 false")


class NoteRequest(BaseModel):
    note: str = ""


def require_admin(authorization: str | None = Header(default=None)) -> None:
    try:
        token = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else ""
        if not token or not verify_token(token):
            raise HTTPException(status_code=401, detail="관리자 로그인이 필요해요")
    except AdminAuthDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def _base(scholarship_id: str) -> Scholarship:
    base = get_base_scholarship(scholarship_id)
    if base is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    return base


def _guard(fn):
    """서비스 오류를 HTTP 오류로: DB 없음 503, 값 오류 422."""
    try:
        return fn()
    except AdminUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except EditError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/login", response_model=LoginResponse)
def login(request: LoginRequest) -> LoginResponse:
    try:
        ok = check_login(request.admin_id, request.password)
    except AdminAuthDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not ok:
        raise HTTPException(status_code=401, detail="관리자 아이디 또는 비밀번호가 올바르지 않습니다.")
    token, expires = issue_token()
    return LoginResponse(token=token, admin_id=admin_id(), name=ADMIN_NAME, expires_at=expires)


@router.get("/scholarships", response_model=AdminListResponse, dependencies=[Depends(require_admin)])
def list_scholarships() -> AdminListResponse:
    """검수 대기열: 모든 공고와 검수 상태."""

    def build() -> AdminListResponse:
        from app.db import repository
        from app.db.session import db_enabled, get_engine

        if not db_enabled():
            raise AdminUnavailable("관리자 기능은 DB가 필요해요")
        process_pending()  # 지난번에 만들지 못한 알림이 있으면 이때 다시 시도한다
        edits = repository.read_edits(get_engine())
        items: list[AdminListItem] = []
        counts = {"pending": 0, "approved": 0, "changed": 0, "needs_check": 0}
        for base in load_base_scholarships():
            stored = edits.get(base.id)
            state = stored["state"] if stored else ("approved" if base.review.status == "approved" else "pending")
            counts[state] += 1
            items.append(AdminListItem(
                scholarship_id=base.id, name=base.name, source=base.source, state=state,
                visible_to_students=state in admin_service.VISIBLE_STATES,
                has_draft=bool(stored and stored["draft"]),
                last_verified_at=stored["last_verified_at"] if stored else None,
                changed_at=stored["changed_at"] if stored else None,
                deadline_school=base.deadlines.school.isoformat() if base.deadlines.school else None,
                deadline_foundation=base.deadlines.foundation.isoformat() if base.deadlines.foundation else None,
            ))
        return AdminListResponse(
            count=len(items), counts=counts, notification_jobs=repository.count_jobs(get_engine()), items=items
        )

    return _guard(build)


@router.get("/scholarships/{scholarship_id}", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def read_scholarship(scholarship_id: str = _ID) -> AdminDetail:
    base = _base(scholarship_id)
    return AdminDetail(scholarship=base, record=_guard(lambda: admin_service.get_record(base)))


@router.put("/scholarships/{scholarship_id}/draft", response_model=DraftResponse, dependencies=[Depends(require_admin)])
def put_draft(fields: EditableFields, scholarship_id: str = _ID) -> DraftResponse:
    """수정본 저장. 승인하기 전까지 학생 화면에는 반영되지 않는다."""
    base = _base(scholarship_id)
    record, changed = _guard(lambda: admin_service.save_draft(base, fields))
    return DraftResponse(scholarship=base, record=record, changed=changed)


@router.post("/scholarships/{scholarship_id}/approve", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_approve(body: NoteRequest | None = None, scholarship_id: str = _ID) -> AdminDetail:
    """수정본(없으면 지금의 승인본)을 승인한다. 승인하면 학생 화면·판정·챗봇에 바로 반영된다."""
    base = _base(scholarship_id)
    note = (body.note.strip() or None) if body else None
    return AdminDetail(scholarship=base, record=_guard(lambda: admin_service.approve(base, note)))


@router.post("/scholarships/{scholarship_id}/flag", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_flag(body: NoteRequest, scholarship_id: str = _ID) -> AdminDetail:
    """확인 필요로 표시한다. 학생 화면·판정·챗봇에서 숨겨진다. 이유(note)가 필요하다."""
    base = _base(scholarship_id)
    return AdminDetail(scholarship=base, record=_guard(lambda: admin_service.flag(base, body.note)))


@router.post("/scholarships/{scholarship_id}/discard", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_discard(scholarship_id: str = _ID) -> AdminDetail:
    """수정본을 버린다. 변경됨이면 이전 승인본으로 돌아간다."""
    base = _base(scholarship_id)
    return AdminDetail(scholarship=base, record=_guard(lambda: admin_service.discard(base)))


@router.post("/notifications/retry", response_model=RetryResponse, dependencies=[Depends(require_admin)])
def retry_notifications() -> RetryResponse:
    """실패한(5번 시도한) 알림 작업을 다시 대기로 돌리고 지금 처리한다."""

    def run() -> RetryResponse:
        from app.db import repository
        from app.db.session import db_enabled, get_engine

        if not db_enabled():
            raise AdminUnavailable("관리자 기능은 DB가 필요해요")
        engine = get_engine()
        reset = repository.reset_failed_jobs(engine)
        result = process_pending(limit=100)
        return RetryResponse(reset=reset, notification_jobs=repository.count_jobs(engine), **result)

    return _guard(run)
