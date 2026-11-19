"""/judge, /dday

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException

from app.judge_models import DdayResponse, ListResponse
from app.models import JudgeResult, JudgeStatus
from app.services.dates import dday_pair
from app.services.judge import judge
from app.services.listing import build_list, to_dday_info
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import get_scholarship, list_scholarships

router = APIRouter(tags=["judge"])


@router.get("/judge", response_model=JudgeResult)
def read_judge(student_id: str, scholarship_id: str) -> JudgeResult:
    """학생 1명 × 장학금 1건의 자격 판정 (코드 판정, AI 호출 없음)."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    return judge(
        student,
        scholarship["conditions"],
        scholarship.get("evidence"),
        student_id=student_id,
        scholarship_id=scholarship_id,
        scholarship_name=scholarship.get("name"),
    )


@router.get("/list", response_model=ListResponse)
def read_list(student_id: str, status: JudgeStatus | None = None) -> ListResponse:
    """학생 맞춤 장학 리스트: 판정 상태별·마감 임박순 (코드 판정, AI 호출 없음)."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return build_list(student, student_id, list_scholarships(), status=status)


@router.get("/dday", response_model=DdayResponse)
def read_dday(scholarship_id: str) -> DdayResponse:
    """장학금 1건의 교내·재단 D-day (한국 시간 기준, 서로 따로 계산)."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    pair = dday_pair(scholarship.get("deadline_school"), scholarship.get("deadline_foundation"))
    return DdayResponse(
        scholarship_id=scholarship_id,
        school=to_dday_info(pair.school),
        foundation=to_dday_info(pair.foundation),
    )
