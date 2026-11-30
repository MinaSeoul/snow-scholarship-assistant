"""Demo-only virtual portal endpoints. No real portal or student data is used."""
from fastapi import APIRouter, HTTPException

from app.models import MockPortalLoginRequest, MockPortalLoginResponse
from app.services.dates import now_kst
from app.services.portal_import import PortalRecord, to_portal_record
from app.services.mock_portal import (
    StudentDataError,
    StudentSummary,
    VirtualStudent,
    get_student,
    list_students,
)

router = APIRouter(prefix="/mock-portal", tags=["mock-portal"])

DEMO_PASSWORD = "snow"


@router.get("/students", response_model=list[StudentSummary])
def read_students() -> list[StudentSummary]:
    """List safe summaries of all demo student scenarios."""
    try:
        return [StudentSummary.model_validate(student, from_attributes=True) for student in list_students()]
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc


@router.post("/login", response_model=MockPortalLoginResponse)
def login(request: MockPortalLoginRequest) -> MockPortalLoginResponse:
    try:
        student = get_student(request.student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None or request.password != DEMO_PASSWORD:
        raise HTTPException(status_code=401, detail="가상 학생 아이디 또는 비밀번호가 올바르지 않습니다.")
    return MockPortalLoginResponse(student_id=student.student_id)


@router.get("/students/{student_id}", response_model=VirtualStudent)
def read_student(student_id: str) -> VirtualStudent:
    """Return one complete demo student profile."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return student


@router.get("/students/{student_id}/record", response_model=PortalRecord, response_model_exclude_none=True)
def read_portal_record(student_id: str) -> PortalRecord:
    """가상 포털이 이 학생에 대해 주는 항목 (실제 포털이 주는 항목과 같은 모양). /profile/import에 그대로 넣을 수 있어요."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return to_portal_record(student, today=now_kst().date())
