"""/documents

담당: ① 백엔드·판정
"""
from fastapi import APIRouter, HTTPException

from app.judge_models import DocumentsResponse
from app.services.documents import build_documents, load_issuers
from app.services.scholarships import get_scholarship

router = APIRouter(tags=["documents"])


@router.get("/documents", response_model=DocumentsResponse)
def read_documents(scholarship_id: str) -> DocumentsResponse:
    """장학금 1건의 제출 서류, 발급처, 준비 시작일(영업일 역산). 코드 계산, AI 호출 없음."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    return build_documents(scholarship, load_issuers())
