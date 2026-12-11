"""/applications (나의 장학금: 지원중·수혜 여부)

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다 (/scraps와 같은 방식).
학생은 다른 API와 같이 student_id 쿼리로 구분한다 (가상 포털은 인증 토큰이 없다).

담당: ② 학생 화면 (나의 장학금)
"""
from typing import Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, Field

from app.judge_models import ListItem
from app.routers.scraps import _require_student
from app.services import applications as service
from app.services.applications import ApplicationUnavailable
from app.services.dates import now_kst
from app.services.listing import build_list
from app.services.scholarships import get_scholarship, load_scholarships

router = APIRouter(prefix="/applications", tags=["applications"])

_ID = Path(pattern=r"^[A-Za-z0-9_-]+$", max_length=64, description="공고 id")

Status = Literal["applying", "awarded", "not_awarded"]


class ApplicationState(BaseModel):
    scholarship_id: str
    status: Status | None = Field(
        description="applying(지원 준비 중) / awarded(수혜 확정) / not_awarded(선발되지 않음). 지원하지 않은 공고는 null"
    )
    alert_enabled: bool = Field(default=False, description="마감 알림(D-7·D-1) 켜짐. 지원을 시작하면 켜짐")
    from_scrap: bool = Field(default=False, description="관심 공고에서 옮겨 왔는지. 지원을 취소하면 관심 공고로 돌아간다")
    applied_at: str | None = Field(default=None, description="지원을 시작한 시각 (ISO, +09:00)")
    result_at: str | None = Field(default=None, description="수혜 여부를 입력한 시각")
    amount: int | None = Field(default=None, description="수혜 금액(원). 학생이 적은 값, 모르면 null")
    ask_from: str | None = Field(default=None, description="수혜 여부를 묻기 시작하는 날 (YYYY-MM-DD)")
    ask_due: bool = Field(default=False, description="지원 준비 중이고 물어볼 날이 지났으면 true (화면에서 수혜 여부를 묻는다)")


class ApplicationEntry(ApplicationState):
    item: ListItem | None = Field(description="/list의 한 줄과 같은 모양(판정·D-day 포함). 공고를 더 볼 수 없으면 null")


class ApplicationListResponse(BaseModel):
    student_id: str
    count: int
    items: list[ApplicationEntry] = Field(description="최근 지원한 순서")


class ApplicationPatch(BaseModel):
    alert_enabled: bool | None = Field(default=None, description="마감 알림 켜기·끄기")
    status: Status | None = Field(default=None, description="결과 입력. applying으로 되돌리면 금액도 지운다")
    amount: int | None = Field(default=None, ge=0, le=1_000_000_000, description="수혜 금액(원). awarded일 때만 저장")


class CancelResponse(BaseModel):
    scholarship_id: str
    status: None = None
    restored_to_saved: bool = Field(description="관심 공고에서 옮겨 왔던 공고라 관심 공고로 되돌렸으면 true")


def _unavailable(exc: ApplicationUnavailable) -> HTTPException:
    return HTTPException(status_code=503, detail=str(exc))


def _state(row: dict) -> dict:
    first = service.ask_from(get_scholarship(row["scholarship_id"]), row["applied_at"])
    return {
        "scholarship_id": row["scholarship_id"], "status": row["status"], "alert_enabled": row["alert_enabled"],
        "from_scrap": row["from_scrap"], "applied_at": row["applied_at"], "result_at": row["result_at"],
        "amount": row["amount"], "ask_from": first.isoformat(),
        "ask_due": row["status"] == "applying" and now_kst().date() >= first,
    }


@router.get("", response_model=ApplicationListResponse)
def read_applications(student_id: str) -> ApplicationListResponse:
    """나의 장학금 (최근 지원순). 판정과 D-day가 함께 와서 한 번 호출로 화면을 그릴 수 있다."""
    student = _require_student(student_id)
    try:
        rows = service.list_applications(student_id)
    except ApplicationUnavailable as exc:
        raise _unavailable(exc) from exc
    wanted = {r["scholarship_id"] for r in rows}
    scholarships = [s for s in load_scholarships().items if s.id in wanted]
    by_id = {item.scholarship_id: item for item in build_list(student, student_id, scholarships).items}
    items = [ApplicationEntry(**_state(r), item=by_id.get(r["scholarship_id"])) for r in rows]
    return ApplicationListResponse(student_id=student_id, count=len(items), items=items)


@router.get("/{scholarship_id}", response_model=ApplicationState)
def read_application(student_id: str, scholarship_id: str = _ID) -> ApplicationState:
    """한 공고의 지원 상태. 지원하지 않았으면 status가 null."""
    _require_student(student_id)
    try:
        row = service.get_application(student_id, scholarship_id)
    except ApplicationUnavailable as exc:
        raise _unavailable(exc) from exc
    return ApplicationState(**_state(row)) if row else ApplicationState(scholarship_id=scholarship_id, status=None)


@router.put("/{scholarship_id}", response_model=ApplicationState)
def start_application(student_id: str, scholarship_id: str = _ID) -> ApplicationState:
    """지원을 시작한다 (지원 준비 중, 마감 알림 켜짐). 관심 공고에 있던 공고는 관심 공고에서 빠진다.
    이미 지원 중이거나 결과를 입력한 공고면 그대로 돌려준다."""
    _require_student(student_id)
    if get_scholarship(scholarship_id) is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    try:
        row = service.start(student_id, scholarship_id)
    except ApplicationUnavailable as exc:
        raise _unavailable(exc) from exc
    return ApplicationState(**_state(row))


@router.patch("/{scholarship_id}", response_model=ApplicationState)
def patch_application(body: ApplicationPatch, student_id: str, scholarship_id: str = _ID) -> ApplicationState:
    """마감 알림을 켜고 끄거나 결과(수혜 확정·선발되지 않음)를 입력한다. 수혜 확정은 관리자 수혜 학생 CSV에 들어간다."""
    _require_student(student_id)
    if body.alert_enabled is None and body.status is None:
        raise HTTPException(status_code=422, detail="alert_enabled 또는 status를 보내 주세요")
    try:
        row = service.update(
            student_id, scholarship_id, alert_enabled=body.alert_enabled, status=body.status, amount=body.amount
        )
    except ApplicationUnavailable as exc:
        raise _unavailable(exc) from exc
    if row is None:
        raise HTTPException(status_code=404, detail="지원한 장학금이 아니에요.")
    return ApplicationState(**_state(row))


@router.delete("/{scholarship_id}", response_model=CancelResponse)
def cancel_application(student_id: str, scholarship_id: str = _ID) -> CancelResponse:
    """지원을 취소한다. 관심 공고에서 옮겨 온 공고면 관심 공고로 되돌린다. 지원하지 않은 공고여도 같은 결과다."""
    _require_student(student_id)
    try:
        restored = service.cancel(student_id, scholarship_id)
    except ApplicationUnavailable as exc:
        raise _unavailable(exc) from exc
    return CancelResponse(scholarship_id=scholarship_id, restored_to_saved=restored)
