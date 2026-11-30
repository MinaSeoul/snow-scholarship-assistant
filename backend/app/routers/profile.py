"""/profile/import (포털 학생 정보 가져오기)

공유 모델(models.py)은 이 기능에 필요한 필드만 더했고, 요청·응답 모델은 이 파일에 둔다.
아무것도 저장하거나 기록하지 않는다. 동의하지 않으면 기록을 처리하지 않고 일반 검색 모드로 답한다.

담당: ① 백엔드·판정
"""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.models import VirtualStudent
from app.services.dates import now_kst
from app.services.portal_import import PortalImportError, PortalRecord, convert

router = APIRouter(prefix="/profile", tags=["profile"])


class ImportRequest(BaseModel):
    consent: bool = Field(description="학생이 학교 포털 정보를 서비스에 제공하는 데 동의했는가")
    record: PortalRecord | None = Field(default=None, description="포털 항목. 동의했을 때만 필요해요")


class ImportResponse(BaseModel):
    mode: Literal["personalized", "general"] = Field(
        description="personalized: 프로필을 만들었어요 / general: 동의하지 않아서 일반 검색만 써요"
    )
    consented: bool
    profile: VirtualStudent | None = Field(default=None, description="동의하지 않으면 null")
    not_provided: list[str] = Field(default_factory=list, description="포털이 주지 않아 비워 둔 항목 (판정에서 정보 부족이 돼요)")
    warnings: list[str] = Field(default_factory=list)


@router.post("/import", response_model=ImportResponse)
def import_profile(request: ImportRequest) -> ImportResponse:
    """포털 항목을 SSA 학생 프로필로 바꿔요. 저장하지 않고 결과만 돌려줘요."""
    if not request.consent:
        return ImportResponse(mode="general", consented=False)
    if request.record is None:
        raise HTTPException(status_code=422, detail="동의했다면 포털 기록(record)이 필요해요")
    try:
        outcome = convert(request.record, today=now_kst().date())
    except PortalImportError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "포털 값을 프로필로 바꿀 수 없어요",
                "issues": [{"field": name, "message": why} for name, why in exc.issues],
            },
        ) from exc
    return ImportResponse(
        mode="personalized", consented=True, profile=outcome.profile,
        not_provided=outcome.not_provided, warnings=outcome.warnings,
    )
