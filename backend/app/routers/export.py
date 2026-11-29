"""/export

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다.

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.services.documents import load_issuers
from app.services.export import build_export
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import load_scholarships

router = APIRouter(prefix="/export", tags=["export"])


class ExportResponse(BaseModel):
    student_id: str
    count: int = Field(description="표에 들어간 장학금 수")
    scholarship_ids: list[str] = Field(description="표에 들어간 공고 id (표와 같은 순서)")
    markdown: str = Field(description="노션 등에 붙여넣을 Markdown. 후보 표와 공고별 준비 서류 체크리스트")


@router.get("", response_model=ExportResponse)
def read_export(
    student_id: str,
    scholarship_ids: str | None = Query(default=None, description="쉼표로 구분한 공고 id. 비우면 후보 전체"),
    include_closed: bool = False,
    include_ineligible: bool = False,
) -> ExportResponse:
    """학생 맞춤 장학금 후보와 준비 서류를 Markdown으로 (저장된 데이터와 코드 판정, AI 호출 없음)."""
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")

    loaded = load_scholarships()
    ids = [i.strip() for i in scholarship_ids.split(",") if i.strip()] if scholarship_ids else None
    if ids:
        known = {s.id for s in loaded.items}
        missing = [i for i in ids if i not in known]
        if missing:
            raise HTTPException(status_code=404, detail=f"장학금을 찾을 수 없습니다: {', '.join(missing)}")

    result = build_export(
        student, student_id, loaded.items, load_issuers(),
        scholarship_ids=ids, include_closed=include_closed, include_ineligible=include_ineligible,
    )
    return ExportResponse(
        student_id=student_id, count=result.count, scholarship_ids=result.scholarship_ids, markdown=result.markdown
    )
