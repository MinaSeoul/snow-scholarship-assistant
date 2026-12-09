"""/judge, /dday

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException, Query

from app.judge_models import DdayResponse, ListResponse, RecommendedResponse
from app.models import JudgeResult, JudgeStatus
from app.services.dates import dday_pair
from app.services.judge import judge
from app.services.listing import build_list, to_dday_info
from app.services.mock_portal import StudentDataError, get_student
from app.services.recommend import recommend
from app.services.scholarships import get_scholarship, load_scholarships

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
    return judge(student, scholarship, student_id=student_id)


@router.get("/list", response_model=ListResponse)
def read_list(student_id: str, status: JudgeStatus | None = None) -> ListResponse:
    """학생 맞춤 장학 리스트: 판정 상태별·마감 임박순 (코드 판정, AI 호출 없음)."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    loaded = load_scholarships()
    return build_list(student, student_id, loaded.items, status=status, warnings=loaded.warnings)


@router.get("/list/recommended", response_model=RecommendedResponse)
def read_recommended(student_id: str, limit: int = Query(default=3, ge=1, le=5)) -> RecommendedResponse:
    """맞춤 목록 위에 보여 줄 추천 공고. 학생 개인 조건이 맞고 직접 확인할 것이 적은 순 (코드 판정, AI 호출 없음).

    "지원 가능"이라는 뜻이 아니다. 자동으로 확인된 조건이 모두 맞고 지역 조건을 사람이 확인해야 하지 않은 공고만 고른다.
    추천할 공고가 없으면 items가 빈 배열이다.
    """
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return recommend(student, student_id, load_scholarships().items, limit=limit)


@router.get("/dday", response_model=DdayResponse)
def read_dday(scholarship_id: str) -> DdayResponse:
    """장학금 1건의 교내·재단 D-day (한국 시간 기준, 서로 따로 계산)."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    deadlines = scholarship.deadlines
    pair = dday_pair(
        deadlines.school.isoformat() if deadlines.school else None,
        deadlines.foundation.isoformat() if deadlines.foundation else None,
    )
    return DdayResponse(
        scholarship_id=scholarship_id,
        school=to_dday_info(pair.school),
        foundation=to_dday_info(pair.foundation),
    )
