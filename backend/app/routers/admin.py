"""/admin (관리자 검수·수정)

응답 모델은 이 파일에 둔다.
로그인으로 받은 토큰을 `Authorization: Bearer <토큰>`으로 보내야 한다 (학생 API와 달리 인증이 필요하다).
DB가 없는 환경에서는 503.

담당: ① 백엔드·판정
"""
import json
import logging
import math
import queue
import threading
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Path, Query, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field, ValidationError

from app.models import Scholarship
from app.routers.scholarships import file_response
from app.services import admin as admin_service
from app.services.admin import ADMIN_NAME, AdminRecord, AdminUnavailable
from app.services.admin_auth import AdminAuthDisabled, admin_id, check_login, issue_token, verify_token
from app.services.admin_edits import EditableFields, EditError
from app.services.notice_files import Attachment, FileError
from app.services.notice_extract import ExtractResult
from app.services.notice_register import NewNotice
from app.services.notifications import process_pending
from app.services import admin_edits, contacts, history, guards, deadline_alerts, mail, mail_templates, notice_extract, notice_files, notice_register, recipients
from app.services.dates import dday, dday_pair, deadline_text, now_kst
from app.services.listing import matches_scholarship, matches_text, normalize_query, organization_names
from app.services.scholarships import get_base_scholarship, load_base_scholarships
from app.snowchat.client import SnowchatError
from app.snowchat.gateway import GatewayClient, get_gateway_client

log = logging.getLogger("ssa.admin")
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
    manual: bool = Field(default=False, description="관리자가 직접 등록한 공고면 true")
    last_verified_at: str | None
    saved_at: str | None = Field(default=None, description="임시저장 상태(pending·changed)인 공고의 마지막 저장 시각. 그 밖에는 null")
    changed_at: str | None
    deadline_school: str | None
    deadline_foundation: str | None
    closed: bool = Field(default=False, description="마감이 모두 지났으면 true (학생 목록과 같은 기준, 마감일이 없으면 false)")


class AdminListResponse(BaseModel):
    count: int
    counts: dict[str, int] = Field(description="상태별 개수 (pending·approved·changed·needs_check)")
    notification_jobs: dict[str, int] = Field(description="알림 작업 현황: pending(대기, 다시 시도 중), failed(5번 실패, 다시 시도 필요)")
    items: list[AdminListItem]
    # 아래는 대기열 화면용. 조건을 주지 않으면 filtered_counts는 counts와 같고, page를 주지 않으면 전체를 보낸다
    filtered_counts: dict[str, int] = Field(default={}, description="교내·교외·검색어 적용 후, 상태 필터 적용 전 상태별 개수 (상태 탭 숫자)")
    total: int = Field(default=0, description="모든 조건 적용 후 공고 수 (페이지로 나누기 전)")
    page: int | None = Field(default=None, description="지금 페이지 (1부터). 나누지 않았으면 null")
    size: int | None = Field(default=None, description="페이지당 공고 수")
    total_pages: int | None = Field(default=None, description="전체 페이지 수 (공고가 없어도 1)")


StateFilter = Literal["pending", "approved", "changed", "needs_check", "draft"]
_DRAFT_STATES = ("pending", "changed")
# 처리할 일이 많은 순서: 미검수 → 변경됨 → 확인 필요 → 승인 (화면 STATE_ORDER와 같음)
_STATE_ORDER: tuple[str, ...] = ("pending", "changed", "needs_check", "approved")


def filter_admin_list(
    listing: AdminListResponse,
    *,
    state: str | None = None,
    source: str | None = None,
    period: str | None = None,
    q: str | None = None,
    organizations: dict[str, list[str]] | None = None,
    page: int | None = None,
    size: int = 20,
) -> AdminListResponse:
    """대기열을 상태 순서 → 공고 id로 정렬하고, 교내·교외·검색어·상태로 거른 뒤 page·size로 자른다.

    검색어는 공고 id·공고명·기관명에서 찾는다. 공고명·기관명은 학생 목록(/list)과 같은 규칙(services/listing.py).
    organizations는 공고 id → 기관명으로 찾을 이름들. page가 total_pages보다 크면 마지막 페이지를 보낸다.
    """
    folded = normalize_query(q)
    base = sorted(
        (
            item for item in listing.items
            if (source is None or item.source == source)
            and (period is None or item.closed == (period == "closed"))
            and (
                matches_text(item.scholarship_id, folded)
                or matches_scholarship(folded, item.name, (organizations or {}).get(item.scholarship_id, ()))
            )
        ),
        key=lambda item: (_STATE_ORDER.index(item.state) if item.state in _STATE_ORDER else len(_STATE_ORDER), item.scholarship_id),
    )
    filtered_counts = {key: 0 for key in listing.counts}
    for item in base:
        filtered_counts[item.state] = filtered_counts.get(item.state, 0) + 1
    wanted = _DRAFT_STATES if state == "draft" else (state,)
    items = [item for item in base if state is None or item.state in wanted]
    update: dict = {"items": items, "filtered_counts": filtered_counts, "total": len(items)}
    if page is not None:
        total_pages = max(1, math.ceil(len(items) / size))
        page = min(page, total_pages)
        start = (page - 1) * size
        update |= {"items": items[start:start + size], "page": page, "size": size, "total_pages": total_pages}
    return listing.model_copy(update=update)


class RetryResponse(BaseModel):
    reset: int = Field(description="다시 대기로 돌린 실패 작업 수")
    done: int = Field(description="이번에 끝낸 작업 수")
    failed: int = Field(description="이번에도 실패한 작업 수")
    notifications: int = Field(description="새로 만든 알림 수")
    notification_jobs: dict[str, int]


class AdminDetail(BaseModel):
    scholarship: Scholarship = Field(description="기본 공고 (관리자 수정 전 값). 승인본은 record.approved")
    record: AdminRecord
    attachments: list[Attachment] = Field(default_factory=list, description="첨부파일 (올린 파일과 공고에 등록된 원문 파일)")
    recipient_count: int = Field(default=0, description="수혜 학생 수 (학생의 장학금 수혜 이력 기준)")
    manual: bool = Field(default=False, description="관리자가 직접 등록한 공고면 true")


class DraftResponse(AdminDetail):
    changed: bool = Field(description="바뀐 내용이 있어 저장했으면 true, 같은 내용이면 false")


class NoteRequest(BaseModel):
    note: str = ""


class ApproveRequest(NoteRequest):
    fields: EditableFields | None = Field(default=None, description="저장하지 않은 수정본. 주면 이 값으로 바로 반영하고 이력은 한 건만 남아요")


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


def _detail(base: Scholarship, record: AdminRecord) -> AdminDetail:
    return AdminDetail(
        scholarship=base, record=record, attachments=notice_files.list_attachments(base), manual=notice_register.is_manual(base.id),
        recipient_count=len(recipients.list_recipients(base)),
    )


def _guard(fn):
    """서비스 오류를 HTTP 오류로: DB 없음 503, 값 오류 422."""
    try:
        return fn()
    except AdminUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except (EditError, FileError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/login", response_model=LoginResponse)
def login(request: LoginRequest, http: Request) -> LoginResponse:
    guards.login_check(http)  # 실패가 너무 많이 쌓였으면 비밀번호를 보기 전에 거절
    try:
        ok = check_login(request.admin_id, request.password)
    except AdminAuthDisabled as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not ok:
        guards.login_failed(http)
        raise HTTPException(status_code=401, detail="관리자 아이디 또는 비밀번호가 올바르지 않습니다.")
    guards.login_succeeded(http)
    token, expires = issue_token()
    return LoginResponse(token=token, admin_id=admin_id(), name=ADMIN_NAME, expires_at=expires)


@router.get("/scholarships", response_model=AdminListResponse, dependencies=[Depends(require_admin)])
def list_scholarships(
    state: StateFilter | None = Query(None, description="검수 상태. draft는 임시저장(pending·changed)을 함께 보낸다"),
    source: Literal["internal", "external"] | None = Query(None, description="교내·교외 장학"),
    period: Literal["open", "closed"] | None = Query(None, description="open 현재 진행, closed 지난 마감"),
    q: str | None = Query(None, max_length=100, description="공고 id·공고명·기관명 검색어"),
    page: int | None = Query(None, ge=1, description="페이지 (1부터). 주지 않으면 전체를 한 번에 보낸다"),
    size: int = Query(20, ge=1, le=100, description="페이지당 공고 수 (page를 줄 때만 씀)"),
) -> AdminListResponse:
    """검수 대기열: 모든 공고와 검수 상태. 상태 순서(미검수 → 변경됨 → 확인 필요 → 승인) → 공고 id 순."""

    def build() -> AdminListResponse:
        from app.db import repository
        from app.db.session import db_enabled, get_engine

        if not db_enabled():
            raise AdminUnavailable("관리자 기능은 DB가 필요해요")
        process_pending()  # 지난번에 만들지 못한 알림이 있으면 이때 다시 시도한다
        edits = repository.read_edits(get_engine())
        manual_ids = repository.read_manual_ids(get_engine())
        saved_times = repository.read_saved_times(get_engine())
        items: list[AdminListItem] = []
        now = now_kst()
        organizations: dict[str, list[str]] = {}
        counts = {"pending": 0, "approved": 0, "changed": 0, "needs_check": 0}
        for base in load_base_scholarships():
            organizations[base.id] = organization_names(base.source, base.organization)
            stored = edits.get(base.id)
            item_state = stored["state"] if stored else ("approved" if base.review.status == "approved" else "pending")
            counts[item_state] += 1
            shown = base
            if stored and stored["approved"]:
                try:
                    shown = admin_edits.apply_fields(base, admin_service.stored_fields(base, stored["approved"]))
                except (EditError, ValueError):
                    log.exception("%s: 승인본을 적용하지 못해 기본 공고를 써요", base.id)
            school, foundation = deadline_text(shown.deadlines.school), deadline_text(shown.deadlines.foundation)
            given = [d for d in (dday(school, now), dday(foundation, now)) if d]
            items.append(AdminListItem(
                scholarship_id=base.id, name=base.name, source=base.source, state=item_state,
                visible_to_students=item_state in admin_service.VISIBLE_STATES,
                has_draft=bool(stored and stored["draft"]),
                manual=base.id in manual_ids,
                last_verified_at=(stored and stored["last_verified_at"]) or admin_service.reviewed_at(base),
                saved_at=saved_times.get(base.id) if item_state in _DRAFT_STATES else None,
                changed_at=stored["changed_at"] if stored else None,
                deadline_school=school,
                deadline_foundation=foundation,
                closed=bool(given) and all(d.closed for d in given),
            ))
        listing = AdminListResponse(
            count=len(items), counts=counts, notification_jobs=repository.count_jobs(get_engine()), items=items
        )
        return filter_admin_list(listing, state=state, source=source, period=period, q=q, organizations=organizations, page=page, size=size)

    return _guard(build)


def _read_uploads(files: list[UploadFile]) -> list[tuple[str, bytes]]:
    return [(f.filename or "", f.file.read(notice_files.MAX_FILE_BYTES + 1)) for f in files[: notice_files.MAX_FILES + 1]]


_EXTRACT_ERRORS = {
    "not_configured": (503, "공고 추출용 SNOWCHAT 키가 설정되지 않았어요 (SNOWCHAT_EXTRACT_API_KEY)"),
    "timeout": (504, "공고를 읽는 데 시간이 너무 오래 걸려요. 파일을 나눠서 다시 시도해 주세요"),
    "no_credits": (503, "SNOWCHAT 크레딧이 부족해요"),
    "rate_limited": (429, "요청이 많아요. 잠시 뒤 다시 시도해 주세요"),
    "maintenance": (503, "SNOWCHAT이 점검 중이에요"),
    "rejected": (422, "SNOWCHAT이 이 파일을 처리하지 못했어요"),
    "bad_response": (502, "공고를 읽은 결과를 알아볼 수 없어요. 다시 시도해 주세요"),
}


@router.post("/extract", response_model=ExtractResult, dependencies=[Depends(require_admin)])
def extract_notice(
    notice_text: str = Form(default="", max_length=20000), files: list[UploadFile] = File(default=[]),
    target: str = Form(default="", max_length=200), gateway: GatewayClient = Depends(get_gateway_client),
) -> ExtractResult:
    uploads = _guard(lambda: _read_uploads(files))
    return _extract(uploads, notice_text, gateway, target=target)


def _extract(uploads, notice_text: str, gateway: GatewayClient, on_step=lambda step: None, target: str = "") -> ExtractResult:
    try:
        return _guard(lambda: notice_extract.extract(uploads, notice_text, gateway, on_step, target))
    except SnowchatError as exc:
        status, message = _EXTRACT_ERRORS.get(exc.kind, (502, "공고를 읽지 못했어요. 잠시 뒤 다시 시도해 주세요"))
        raise HTTPException(status_code=status, detail=message) from exc


@router.post("/extract/stream", dependencies=[Depends(require_admin)], response_class=StreamingResponse)
def extract_notice_stream(
    notice_text: str = Form(default="", max_length=20000), files: list[UploadFile] = File(default=[]),
    target: str = Form(default="", max_length=200), gateway: GatewayClient = Depends(get_gateway_client),
) -> StreamingResponse:
    return _extract_stream(_guard(lambda: _read_uploads(files)), notice_text, gateway, target)


@router.post("/scholarships/{scholarship_id}/extract/stream", dependencies=[Depends(require_admin)], response_class=StreamingResponse)
def extract_saved_stream(scholarship_id: str = _ID, gateway: GatewayClient = Depends(get_gateway_client)) -> StreamingResponse:
    base = _base(scholarship_id)
    uploads = notice_files.notice_uploads(base)
    if not uploads and not (base.notice_text or "").strip():
        raise HTTPException(status_code=422, detail="읽을 공고 파일이나 본문이 없어요")
    return _extract_stream(uploads, "" if uploads else base.notice_text or "", gateway, base.name)


def _extract_stream(uploads: list[tuple[str, bytes]], notice_text: str, gateway: GatewayClient, target: str = "") -> StreamingResponse:
    events: queue.Queue[dict | None] = queue.Queue()

    def work() -> None:
        try:
            result = _extract(uploads, notice_text, gateway, lambda step: events.put({"step": step}), target)
            events.put({"result": result.model_dump(mode="json")})
        except HTTPException as exc:
            events.put({"error": exc.detail})
        except Exception:
            log.exception("공고 자동 채우기 실패")
            events.put({"error": "공고를 읽지 못했어요. 잠시 뒤 다시 시도해 주세요"})
        finally:
            events.put(None)

    def lines():
        threading.Thread(target=work, daemon=True).start()
        while (event := events.get()) is not None:
            yield json.dumps(event, ensure_ascii=False) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.post("/scholarships", response_model=AdminDetail, status_code=201, dependencies=[Depends(require_admin)])
def register_scholarship(
    payload: str = Form(description="NewNotice JSON"), files: list[UploadFile] = File(default=[]),
) -> AdminDetail:
    try:
        notice = NewNotice.model_validate_json(payload)
    except ValidationError as exc:
        first = exc.errors()[0]
        raise HTTPException(status_code=422, detail=f"입력값을 확인해 주세요 ({'.'.join(map(str, first['loc']))}: {first['msg']})") from exc
    base = _guard(lambda: notice_register.register(notice, _read_uploads(files)))
    return _detail(base, _guard(lambda: admin_service.get_record(base)))


@router.post("/scholarships/{scholarship_id}/files", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def upload_files(files: list[UploadFile] = File(), scholarship_id: str = _ID) -> AdminDetail:
    base = _base(scholarship_id)
    _guard(lambda: notice_files.upload(base, _read_uploads(files)))
    return _detail(base, _guard(lambda: admin_service.get_record(base)))


@router.put("/scholarships/{scholarship_id}/files/{filename}", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def replace_file(filename: str, file: UploadFile = File(), scholarship_id: str = _ID) -> AdminDetail:
    base = _base(scholarship_id)
    [(name, data)] = _read_uploads([file])
    _guard(lambda: notice_files.replace(base, filename, name, data))
    return _detail(base, _guard(lambda: admin_service.get_record(base)))


@router.delete("/scholarships/{scholarship_id}/files/{file_id}", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def delete_file(file_id: int, scholarship_id: str = _ID) -> AdminDetail:
    base = _base(scholarship_id)
    _guard(lambda: notice_files.remove(base, file_id))
    return _detail(base, _guard(lambda: admin_service.get_record(base)))


@router.get("/scholarships/{scholarship_id}/files/{filename}", dependencies=[Depends(require_admin)])
def read_file(filename: str, scholarship_id: str = _ID):
    return file_response(_base(scholarship_id), filename, download=False)


class Group(BaseModel):
    group_id: str
    name: str
    rounds: int = Field(description="이력표에 있는 지난 공고 수")


class GroupsResponse(BaseModel):
    items: list[Group]


@router.get("/groups", response_model=GroupsResponse, dependencies=[Depends(require_admin)])
def list_groups() -> GroupsResponse:
    groups = history.list_groups(load_base_scholarships())
    return GroupsResponse(items=[Group(group_id=g, name=name, rounds=rounds) for g, name, rounds in groups])


class ContactsResponse(BaseModel):
    items: list[contacts.Contact]


@router.get("/contacts", response_model=ContactsResponse, dependencies=[Depends(require_admin)])
def list_contacts() -> ContactsResponse:
    return ContactsResponse(items=_guard(contacts.list_contacts))


@router.get("/scholarships/{scholarship_id}", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def read_scholarship(scholarship_id: str = _ID) -> AdminDetail:
    base = _base(scholarship_id)
    return _detail(base, _guard(lambda: admin_service.get_record(base)))


@router.get("/scholarships/{scholarship_id}/recipients.csv", dependencies=[Depends(require_admin)], response_class=Response)
def download_recipients(scholarship_id: str = _ID) -> Response:
    data = recipients.to_csv(recipients.list_recipients(_base(scholarship_id)))
    return Response(data, media_type="text/csv; charset=utf-8", headers={"Cache-Control": "no-store"})


@router.put("/scholarships/{scholarship_id}/draft", response_model=DraftResponse, dependencies=[Depends(require_admin)])
def put_draft(fields: EditableFields, scholarship_id: str = _ID) -> DraftResponse:
    """수정본 저장. 승인하기 전까지 학생 화면에는 반영되지 않는다."""
    base = _base(scholarship_id)
    record, changed = _guard(lambda: admin_service.save_draft(base, fields))
    return DraftResponse(**dict(_detail(base, record)), changed=changed)


@router.post("/scholarships/{scholarship_id}/approve", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_approve(body: ApproveRequest | None = None, scholarship_id: str = _ID) -> AdminDetail:
    """수정본(없으면 지금의 승인본)을 승인한다. 승인하면 학생 화면·판정·챗봇에 바로 반영된다."""
    base = _base(scholarship_id)
    note = (body.note.strip() or None) if body else None
    return _detail(base, _guard(lambda: admin_service.approve(base, note, body.fields if body else None)))


@router.post("/scholarships/{scholarship_id}/flag", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_flag(body: NoteRequest, scholarship_id: str = _ID) -> AdminDetail:
    """확인 필요로 표시한다. 학생 화면·판정·챗봇에서 숨겨진다. 이유(note)가 필요하다."""
    base = _base(scholarship_id)
    return _detail(base, _guard(lambda: admin_service.flag(base, body.note)))


@router.post("/scholarships/{scholarship_id}/discard", response_model=AdminDetail, dependencies=[Depends(require_admin)])
def post_discard(scholarship_id: str = _ID) -> AdminDetail:
    """수정본을 버린다. 변경됨이면 이전 승인본으로 돌아간다."""
    base = _base(scholarship_id)
    return _detail(base, _guard(lambda: admin_service.discard(base)))


class DeleteResponse(BaseModel):
    deleted: str = Field(description="삭제한 공고 id")


@router.delete("/scholarships/{scholarship_id}", response_model=DeleteResponse, dependencies=[Depends(require_admin)])
def delete_scholarship(scholarship_id: str = _ID) -> DeleteResponse:
    base = _base(scholarship_id)
    _guard(lambda: admin_service.remove(base))
    return DeleteResponse(deleted=base.id)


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


# ---------- 마감 알림: 상태, 테스트 발송, 지금 실행 ----------

class MailStatus(BaseModel):
    provider: str = Field(description="resend / brevo / 비어 있으면 설정 없음")
    configured: bool
    api_key_set: bool
    from_set: bool


class AlertRow(BaseModel):
    student_id: str
    scholarship_id: str
    stage: str
    deadline: str
    mail_status: str
    mail_error: str | None
    created_at: str


class AlertsResponse(BaseModel):
    mail: MailStatus
    counts: dict[str, int] = Field(description="메일 상태별 마감 알림 수 (pending·sent·failed·skipped)")
    recent: list[AlertRow]


class TestSendRequest(BaseModel):
    to: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", description="받을 주소 (시연용으로 팀원 주소)")
    scholarship_id: str
    stage: Literal["d7", "d1"] = "d7"
    student_name: str = "테스트 학생"


class TestSendResponse(BaseModel):
    status: Literal["sent", "failed", "not_configured"]
    provider: str
    message_id: str | None = None
    error: str | None = None
    subject: str
    preview: str = Field(description="보냈거나 보낼 메일 본문 (설정이 없어도 문구를 확인할 수 있어요)")


class RunNowResponse(BaseModel):
    alerts_created: int
    mail: dict[str, int]
    mail_configured: bool


@router.get("/alerts", response_model=AlertsResponse, dependencies=[Depends(require_admin)])
def read_alerts() -> AlertsResponse:
    """마감 알림 현황: 메일 설정 여부(키는 보여 주지 않아요), 상태별 개수, 최근 20건."""

    def build() -> AlertsResponse:
        from app.db import repository
        from app.db.session import db_enabled, get_engine

        if not db_enabled():
            raise AdminUnavailable("관리자 기능은 DB가 필요해요")
        engine = get_engine()
        settings = mail.mail_settings()
        return AlertsResponse(
            mail=MailStatus(provider=settings.provider, configured=settings.configured,
                            api_key_set=bool(settings.api_key), from_set=bool(settings.from_email)),
            counts=repository.count_alerts(engine),
            recent=[AlertRow(**{k: row[k] for k in AlertRow.model_fields}) for row in repository.read_alerts(engine, limit=20)],
        )

    return _guard(build)


@router.post("/alerts/test-send", response_model=TestSendResponse, dependencies=[Depends(require_admin)])
def test_send(body: TestSendRequest) -> TestSendResponse:
    """시연용 테스트 발송. 공고의 실제 마감으로 마감 알림 메일을 만들어 한 통 보내요 (기록하지 않아요).
    메일 설정이 없으면 보내지 않고 `status: not_configured`와 문구 미리보기만 돌려줘요."""
    scholarship = _base(body.scholarship_id)
    pair = dday_pair(
        deadline_text(scholarship.deadlines.school),
        deadline_text(scholarship.deadlines.foundation),
        now_kst(),
    )
    given = [(kind, d) for kind, d in (("school", pair.school), ("foundation", pair.foundation)) if d]
    kind, deadline = (given[0][0], given[0][1].deadline) if given else ("school", "2026-12-31T23:59")
    days_left = 1 if body.stage == "d1" else 7
    subject, text, html = mail_templates.render_deadline_mail(
        student_name=body.student_name, scholarship_id=scholarship.id, name=scholarship.name, stage=body.stage,
        kind=kind, deadline=deadline, days_left=days_left, source_url=deadline_alerts._first_url(scholarship.source_url),
    )
    result = mail.send_mail(body.to, subject, text, html)
    return TestSendResponse(
        status=result.status, provider=result.provider, message_id=result.message_id, error=result.error,
        subject=subject, preview=text,
    )


@router.post("/alerts/run", response_model=RunNowResponse, dependencies=[Depends(require_admin)])
def run_now() -> RunNowResponse:
    """하루 1회 작업을 지금 실행해요 (시연용). 같은 알림은 한 번만 만들고 이미 보낸 메일은 다시 보내지 않아요."""

    def run() -> RunNowResponse:
        from app.db.session import db_enabled

        if not db_enabled():
            raise AdminUnavailable("관리자 기능은 DB가 필요해요")
        result = deadline_alerts.run_daily()
        return RunNowResponse(alerts_created=result["alerts_created"], mail=result["mail"], mail_configured=mail.mail_settings().configured)

    return _guard(run)
