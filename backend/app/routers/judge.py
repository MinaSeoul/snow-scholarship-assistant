"""/judge, /dday

담당: ① 백엔드·판정
"""
from typing import Literal

from fastapi import APIRouter, HTTPException, Query

from app.judge_models import ConditionCheckRequest, DdayResponse, ListResponse, ListSort
from app.models import Category, JudgeResult, JudgeStatus
from app.services.dates import dday_pair, deadline_text
from app.services.condition_checks import CheckNotAllowed, checks_for, set_check
from app.services.judge import judge
from app.services.listing import build_list, filter_and_page, organization_index, to_dday_info
from app.services.mock_portal import StudentDataError, get_student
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
    return judge(student, scholarship, student_id=student_id, checks=checks_for(student_id, scholarship_id))


@router.put("/judge/checks", response_model=JudgeResult)
def put_condition_check(body: ConditionCheckRequest) -> JudgeResult:
    """학생이 "직접 확인" 조건을 원문을 보고 확인한 결과를 저장하고, 다시 판정한 결과를 돌려준다.

    직접 확인 조건만 받는다 (정보 부족·우대·판정 제외·없는 키는 422). 정보 부족은 프로필·포털 정보로 채운다.
    """
    try:
        student = get_student(body.student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    scholarship = get_scholarship(body.scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    base = judge(student, scholarship, student_id=body.student_id)
    try:
        checks = set_check(body.student_id, body.scholarship_id, body.key, body.value, base)
    except CheckNotAllowed as exc:
        raise HTTPException(
            status_code=422,
            detail="직접 확인할 조건이 아니에요. 정보가 없는 조건은 프로필이나 포털 정보로 채워 주세요.",
        ) from exc
    return judge(student, scholarship, student_id=body.student_id, checks=checks)


@router.get("/list", response_model=ListResponse)
def read_list(
    student_id: str,
    q: str | None = Query(
        None, max_length=100,
        description="공고명·기관명 검색어 (부분 일치, 띄어쓰기·대소문자 무시, (재)는 재단으로 봄, 교내 공고는 숙명여자대학교로도 찾음)",
    ),
    status: JudgeStatus | None = None,
    source: Literal["internal", "external"] | None = Query(None, description="교내·교외 장학"),
    category: Category | None = Query(None, description="장학 유형"),
    exclude_closed: bool = Query(False, description="마감된 공고 빼기"),
    period: Literal["open", "closed"] | None = Query(None, description="open 현재 진행, closed 지난 마감"),
    sort: ListSort = Query("recommended", description="recommended: 추천순 / deadline: 마감 임박순"),
    page: int | None = Query(None, ge=1, description="페이지 (1부터). 주지 않으면 전체를 한 번에 보낸다"),
    size: int = Query(10, ge=1, le=50, description="페이지당 공고 수 (page를 줄 때만 씀)"),
) -> ListResponse:
    """학생 맞춤 장학 리스트: 판정 상태별·마감 임박순 (코드 판정, AI 호출 없음).

    판정과 정렬은 전체 공고로 먼저 하고, 검색어·필터를 적용한 뒤 page·size로 자른다.
    """
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    loaded = load_scholarships()
    listing = build_list(student, student_id, loaded.items, warnings=loaded.warnings)
    return filter_and_page(
        listing,
        q=q,
        organizations=organization_index(loaded.items),
        status=status,
        source=source,
        category=category,
        exclude_closed=exclude_closed,
        period=period,
        sort=sort,
        page=page,
        size=size,
    )


@router.get("/dday", response_model=DdayResponse)
def read_dday(scholarship_id: str) -> DdayResponse:
    """장학금 1건의 교내·재단 D-day (한국 시간 기준, 서로 따로 계산)."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    deadlines = scholarship.deadlines
    pair = dday_pair(
        deadline_text(deadlines.school),
        deadline_text(deadlines.foundation),
    )
    return DdayResponse(
        scholarship_id=scholarship_id,
        school=to_dday_info(pair.school),
        foundation=to_dday_info(pair.foundation),
    )
