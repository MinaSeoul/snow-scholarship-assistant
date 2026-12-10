"""/profile/import (포털 학생 정보 가져오기), /profile/consent (개인정보 활용 동의), /profile/edits (SSA 직접 입력 항목)

공유 모델(models.py)은 이 기능에 필요한 필드만 더했고, 요청·응답 모델은 이 파일에 둔다.
- /profile/import: 아무것도 저장하거나 기록하지 않는다. 동의하지 않으면 기록을 처리하지 않고 일반 검색 모드로 답한다.
- /profile/consent: 학생마다 최초 1회. 약관 버전이 바뀌면 다시 받는다 (services/consent.py).
- /profile/edits: 포털 연동 항목은 읽기 전용(403), SSA 자체 입력 항목만 저장한다 (services/profile_edits.py).

담당: ① 백엔드·판정
"""
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.models import VirtualStudent
from app.services import consent as consent_service
from app.services.dates import now_kst
from app.services.mock_portal import StudentDataError, get_portal_student
from app.services.portal_import import PortalImportError, PortalRecord, convert
from app.services.profile_edits import (
    IDENTITY_FIELDS, PORTAL_FIELDS, SSA_FIELDS, PortalFieldLocked, ProfileEditError, apply_edits, read_edits, save_edits,
)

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


# ---------- 개인정보 활용 동의 (최초 1회) ----------


def _portal_student(student_id: str) -> VirtualStudent:
    try:
        student = get_portal_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return student


class ConsentResponse(BaseModel):
    student_id: str
    consented: bool = Field(description="지금 약관 버전에 동의했는가. false면 로그인할 때 동의 화면을 보여 줘요")
    consented_at: str | None = Field(default=None, description="마지막으로 동의한 시각 (+09:00)")
    agreed_version: str | None = Field(default=None, description="마지막으로 동의한 약관 버전")
    terms_version: str = Field(description="지금 약관 버전")
    purposes: list[str] = Field(description="수집·활용 목적 (동의 화면에 그대로 보여 줘요)")
    items: list[str] = Field(description="활용하는 정보 묶음")


class ConsentTerms(BaseModel):
    terms_version: str = Field(description="지금 약관 버전")
    purposes: list[str] = Field(description="수집·활용 목적")
    items: list[str] = Field(description="활용하는 정보 묶음")


class ConsentRequest(BaseModel):
    agree: bool = Field(description="동의하면 true. false는 저장하지 않고 422로 답해요")


def _consent_response(student_id: str, status: consent_service.ConsentStatus) -> ConsentResponse:
    return ConsentResponse(
        student_id=student_id, consented=status.consented, consented_at=status.consented_at,
        agreed_version=status.agreed_version, terms_version=consent_service.TERMS_VERSION,
        purposes=list(consent_service.PURPOSES), items=list(consent_service.ITEMS),
    )


@router.get("/consent/terms", response_model=ConsentTerms)
def read_consent_terms() -> ConsentTerms:
    """로그인 전 동의 팝업에 보여 줄 약관 (학생 정보 없이 부를 수 있어요)."""
    return ConsentTerms(
        terms_version=consent_service.TERMS_VERSION,
        purposes=list(consent_service.PURPOSES), items=list(consent_service.ITEMS),
    )


@router.get("/consent", response_model=ConsentResponse)
def read_consent(student_id: str) -> ConsentResponse:
    """개인정보 활용 동의 여부. 지금 약관 버전에 동의한 기록이 있으면 동의 화면을 건너뛰어요."""
    _portal_student(student_id)
    return _consent_response(student_id, consent_service.get_consent(student_id))


@router.post("/consent", response_model=ConsentResponse)
def post_consent(student_id: str, request: ConsentRequest) -> ConsentResponse:
    """동의를 저장해요 (이미 동의했으면 처음 동의한 시각을 그대로 둬요)."""
    _portal_student(student_id)
    if not request.agree:
        raise HTTPException(status_code=422, detail="개인정보 활용에 동의해야 맞춤 장학금 추천을 쓸 수 있어요")
    return _consent_response(student_id, consent_service.record_consent(student_id))


# ---------- 프로필 권한 분리: 포털 연동 항목은 읽기 전용, SSA 자체 입력 항목만 수정 ----------


class ProfileEditsResponse(BaseModel):
    student_id: str
    portal_fields: list[str] = Field(description="포털 연동 항목 (읽기 전용, 수정하면 403)")
    ssa_fields: list[str] = Field(description="SSA에서 직접 입력하는 항목")
    edited: list[str] = Field(description="학생이 SSA에서 직접 입력한 항목 (나머지 SSA 항목은 가상 학생 기본값)")
    updated_at: str | None = Field(default=None, description="마지막으로 직접 입력한 시각 (+09:00)")
    profile: VirtualStudent = Field(description="포털 값 위에 직접 입력 값을 덮어 쓴 프로필 (판정에 쓰는 값)")


class ProfileEditsRequest(BaseModel):
    changes: dict[str, Any] = Field(
        description="바꿀 SSA 항목 → 값. 보내지 않은 항목은 그대로 두고, null·빈 값은 미입력으로 되돌려요",
        examples=[{"income_bracket": 3, "special_status": ["다자녀"], "employed": False}],
    )


def _edits_response(student_id: str, profile: VirtualStudent, fields: dict, updated_at: str | None) -> ProfileEditsResponse:
    return ProfileEditsResponse(
        student_id=student_id, portal_fields=list(PORTAL_FIELDS), ssa_fields=list(SSA_FIELDS),
        edited=[name for name in SSA_FIELDS if name in fields], updated_at=updated_at, profile=profile,
    )


@router.get("/edits", response_model=ProfileEditsResponse)
def read_profile_edits(student_id: str) -> ProfileEditsResponse:
    """항목별 출처(포털 연동·SSA 직접 입력)와 직접 입력을 반영한 프로필."""
    base = _portal_student(student_id)
    fields, updated_at = read_edits(student_id)
    return _edits_response(student_id, apply_edits(base), fields, updated_at)


@router.put("/edits", response_model=ProfileEditsResponse)
def put_profile_edits(student_id: str, request: ProfileEditsRequest) -> ProfileEditsResponse:
    """SSA 직접 입력 항목을 저장해요. 포털 연동·식별 항목이 하나라도 있으면 아무것도 저장하지 않고 403.

    화면에서 막는 것과 별개로 서버에서도 거절한다 (포털 DB와 SSA DB가 어긋나지 않게).
    """
    base = _portal_student(student_id)
    if not request.changes:
        raise HTTPException(status_code=422, detail="바꿀 항목이 없어요")
    try:
        profile, fields, updated_at = save_edits(base, request.changes)
    except PortalFieldLocked as exc:
        raise HTTPException(
            status_code=403,
            detail={
                "message": "학교 포털에서 불러온 정보는 SSA에서 고칠 수 없어요. 학교 포털에서 바꿔 주세요",
                "issues": [
                    {"field": name, "message": "식별 정보라 고칠 수 없어요" if name in IDENTITY_FIELDS else "포털 연동 항목이에요"}
                    for name in exc.fields
                ],
            },
        ) from exc
    except ProfileEditError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "저장할 수 없는 값이 있어요",
                "issues": [{"field": name, "message": why} for name, why in exc.issues],
            },
        ) from exc
    return _edits_response(student_id, profile, fields, updated_at)
