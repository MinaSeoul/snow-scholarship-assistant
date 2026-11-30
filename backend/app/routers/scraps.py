"""/scraps (관심 공고)

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다.
학생은 다른 API와 같이 student_id 쿼리로 구분한다 (가상 포털은 인증 토큰이 없다).

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, Field

from app.judge_models import ListItem
from app.services.listing import build_list
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import get_scholarship, load_scholarships
from app.services.scraps import ScrapUnavailable, add_scrap, list_scraps, remove_scrap

router = APIRouter(prefix="/scraps", tags=["scraps"])

_ID = Path(pattern=r"^[A-Za-z0-9_-]+$", max_length=64, description="공고 id")


class ScrapBody(BaseModel):
    alert_enabled: bool | None = Field(
        default=None,
        description="마감 알림(D-7·D-1) 켜기. 비우면 새로 저장할 때는 꺼짐, 이미 저장돼 있으면 기존 값 유지",
    )


class ScrapEntry(BaseModel):
    scholarship_id: str
    scraped_at: str = Field(description="저장한 시각 (ISO, +09:00)")
    alert_enabled: bool = Field(description="마감 알림 켜짐 (기본 꺼짐)")
    item: ListItem | None = Field(
        description="/list의 한 줄과 같은 모양(판정·D-day 포함). 공고를 더 볼 수 없으면 null"
    )


class ScrapListResponse(BaseModel):
    student_id: str
    count: int
    items: list[ScrapEntry] = Field(description="최근 저장한 순서")


class ScrapState(BaseModel):
    scholarship_id: str
    scraped: bool
    scraped_at: str | None = Field(default=None, description="저장했을 때만. 이미 저장돼 있었다면 처음 저장한 시각")
    alert_enabled: bool | None = Field(default=None, description="저장했을 때만. 마감 알림 켜짐")


def _require_student(student_id: str):
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return student


def _unavailable(exc: ScrapUnavailable) -> HTTPException:
    return HTTPException(status_code=503, detail=str(exc))


@router.get("", response_model=ScrapListResponse)
def read_scraps(student_id: str) -> ScrapListResponse:
    """내 관심 공고 (최근 저장순). 판정과 D-day가 함께 와서 한 번 호출로 화면을 그릴 수 있다."""
    student = _require_student(student_id)
    try:
        saved = list_scraps(student_id)
    except ScrapUnavailable as exc:
        raise _unavailable(exc) from exc
    wanted = {sid for sid, _, _ in saved}
    scholarships = [s for s in load_scholarships().items if s.id in wanted]
    by_id = {item.scholarship_id: item for item in build_list(student, student_id, scholarships).items}
    items = [
        ScrapEntry(scholarship_id=sid, scraped_at=at, alert_enabled=alert, item=by_id.get(sid))
        for sid, at, alert in saved
    ]
    return ScrapListResponse(student_id=student_id, count=len(items), items=items)


@router.put("/{scholarship_id}", response_model=ScrapState)
def put_scrap(student_id: str, scholarship_id: str = _ID, body: ScrapBody | None = None) -> ScrapState:
    """관심 공고로 저장. 이미 저장돼 있어도 같은 결과다. 본문 `{"alert_enabled": true}`로 마감 알림을 켠다."""
    _require_student(student_id)
    if get_scholarship(scholarship_id) is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    try:
        saved_at, alert = add_scrap(student_id, scholarship_id, body.alert_enabled if body else None)
    except ScrapUnavailable as exc:
        raise _unavailable(exc) from exc
    return ScrapState(scholarship_id=scholarship_id, scraped=True, scraped_at=saved_at, alert_enabled=alert)


@router.delete("/{scholarship_id}", response_model=ScrapState)
def delete_scrap(student_id: str, scholarship_id: str = _ID) -> ScrapState:
    """관심 공고에서 뺀다. 저장돼 있지 않아도 같은 결과다 (공고가 사라진 뒤에도 뺄 수 있다)."""
    _require_student(student_id)
    try:
        remove_scrap(student_id, scholarship_id)
    except ScrapUnavailable as exc:
        raise _unavailable(exc) from exc
    return ScrapState(scholarship_id=scholarship_id, scraped=False)
