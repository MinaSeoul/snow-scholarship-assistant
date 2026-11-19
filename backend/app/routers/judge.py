"""/judge, /dday

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException

from app.judge_models import JudgeResponse
from app.services.judge import judge
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import get_scholarship

router = APIRouter(tags=["judge"])


@router.get("/judge", response_model=JudgeResponse)
def read_judge(student_id: str, scholarship_id: str) -> JudgeResponse:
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
    )
