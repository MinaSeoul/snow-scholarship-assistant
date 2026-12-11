"""/profile/master-essay · /profile/experience-files (프로필에 올려 두는 마스터 자소서·이력 자료)

학생이 프로필에서 미리 써 두고 올려 두면, 공고의 지원서 작성 화면이 불러와 쓴다.
공고에서 어떤 항목·자료를 뺄지는 화면이 정해서 AI 요청에 실어 보내는 것으로 끝나고, 서버에 저장하지 않는다.
공유 모델(models.py)은 바꾸지 않고, 요청·응답 모델은 이 파일에 둔다.
학생은 다른 API와 같이 student_id 쿼리로 구분한다 (가상 포털은 인증 토큰이 없다).

담당: ① 백엔드·판정 (D 묶음)
"""
from fastapi import APIRouter, File, HTTPException, Path, UploadFile
from pydantic import BaseModel, Field

from app.routers.scraps import _require_student
from app.services import profile_materials as materials
from app.services.experience_file import MAX_FILE_BYTES, ExperienceFileError, convert_experience_file, normalize_experience_text

router = APIRouter(prefix="/profile", tags=["profile"])

MASTER_MAX_CHARS = 2000  # data/master_essay_template.json의 max_chars_per_item과 같아야 한다 (테스트가 확인)
_ITEM = Path(pattern=r"^[a-z_]+$", max_length=40, description="마스터 자소서 항목 id")


class MasterItem(BaseModel):
    id: str
    title: str
    guide: str = Field(description="항목별 작성 안내")
    sensitive: bool = Field(description="경제적 상황처럼 민감한 항목. 화면에서 선택 작성임을 분명히 보여 주세요")
    required: bool = Field(description="항상 false (모든 항목은 선택)")
    used_for: list[str] = Field(description="이 항목이 쓰이는 공고 문항 종류")
    text: str = Field(description="저장한 글. 안 썼으면 빈 문자열")
    updated_at: str | None = Field(default=None, description="마지막으로 저장한 시각 (ISO, +09:00). 안 썼으면 null")


class MasterEssayResponse(BaseModel):
    student_id: str
    common_guide: str
    max_chars_per_item: int
    items: list[MasterItem] = Field(description="틀의 항목 순서대로. 안 쓴 항목도 포함")


class MasterSaveBody(BaseModel):
    text: str = Field(max_length=MASTER_MAX_CHARS, description="항목 글. 공백뿐이거나 비어 있으면 그 항목을 지운다")


class ExperienceEntry(BaseModel):
    id: int
    name: str
    kind: str = Field(description="xlsx, csv, md, txt, docx, pdf, text(직접 입력)")
    text: str = Field(description="`칸 | 칸` 한 줄씩 정리된 텍스트. 학생이 고칠 수 있다")
    chars: int
    updated_at: str


class ExperienceListResponse(BaseModel):
    student_id: str
    max_files: int
    max_chars_per_file: int
    count: int
    files: list[ExperienceEntry] = Field(description="올린 순서")


class ExperienceTextBody(BaseModel):
    name: str | None = Field(default=None, max_length=80, description="비우면 '직접 입력한 이력'")
    text: str = Field(min_length=1, max_length=20000, description="붙여 넣은 경험 목록. 표 정리 규칙을 적용하고 4,000자까지만 저장")


class ExperienceUpdateBody(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    text: str | None = Field(default=None, max_length=materials.MAX_EXPERIENCE_CHARS, description="학생이 개인정보 줄 등을 지운 글. 비어 있을 수 없다")


def _unavailable(exc: materials.MaterialsUnavailable) -> HTTPException:
    return HTTPException(status_code=503, detail=str(exc))


def _entry(row: dict) -> ExperienceEntry:
    return ExperienceEntry(chars=len(row["text"]), **row)


def _master_item(template_item: dict, saved: dict[str, tuple[str, str]]) -> MasterItem:
    text, updated = saved.get(template_item["id"], ("", None))
    return MasterItem(
        id=template_item["id"], title=template_item["title"], guide=template_item["guide"],
        sensitive=template_item["sensitive"], required=template_item["required"], used_for=template_item["used_for"],
        text=text, updated_at=updated,
    )


@router.get("/master-essay", response_model=MasterEssayResponse)
def read_master_essay(student_id: str) -> MasterEssayResponse:
    """마스터 자소서: 틀의 5개 항목과 학생이 쓴 글. 한 번 호출로 화면을 그릴 수 있다."""
    _require_student(student_id)
    try:
        saved = materials.read_master(student_id)
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    template = materials.load_template()
    return MasterEssayResponse(
        student_id=student_id, common_guide=template["common_guide"], max_chars_per_item=template["max_chars_per_item"],
        items=[_master_item(i, saved) for i in template["items"]],
    )


@router.put("/master-essay/{item_id}", response_model=MasterItem)
def put_master_essay(student_id: str, body: MasterSaveBody, item_id: str = _ITEM) -> MasterItem:
    """항목 하나를 저장한다. 모든 항목은 선택이라 비워서 보내면 그 항목이 지워진다."""
    _require_student(student_id)
    template_item = next((i for i in materials.load_template()["items"] if i["id"] == item_id), None)
    if template_item is None:
        raise HTTPException(status_code=404, detail="마스터 자소서에 없는 항목이에요.")
    try:
        updated = materials.save_master(student_id, item_id, body.text)
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    return _master_item(template_item, {item_id: (body.text.strip(), updated)} if updated else {})


@router.get("/experience-files", response_model=ExperienceListResponse)
def read_experience_files(student_id: str) -> ExperienceListResponse:
    """프로필에 올려 둔 이력 자료 목록 (올린 순서)."""
    _require_student(student_id)
    try:
        rows = materials.list_experience_files(student_id)
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    return ExperienceListResponse(
        student_id=student_id, max_files=materials.MAX_EXPERIENCE_FILES, max_chars_per_file=materials.MAX_EXPERIENCE_CHARS,
        count=len(rows), files=[_entry(r) for r in rows],
    )


@router.post("/experience-files", response_model=ExperienceEntry, status_code=201)
def upload_experience_file(student_id: str, file: UploadFile = File(...)) -> ExperienceEntry:
    """이력 파일을 올린다. 서버가 텍스트로 바꿔 저장하고 파일 자체는 저장하지 않는다 (규칙은 /feedback/experiences/convert와 같다)."""
    _require_student(student_id)
    # def(동기)로 둬서 FastAPI가 스레드풀에서 실행한다: 파일 변환(PDF·문서 해석)이 오래 걸려도 다른 요청이 멈추지 않는다.
    data = file.file.read(MAX_FILE_BYTES + 1)
    try:
        converted = convert_experience_file(file.filename or "", data, materials.MAX_EXPERIENCE_CHARS)
        row = materials.add_experience_file(student_id, (file.filename or "이력 파일")[:80], converted.kind, converted.text)
    except ExperienceFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except materials.MaterialsLimit as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    return _entry(row)


@router.post("/experience-files/text", response_model=ExperienceEntry, status_code=201)
def add_experience_text(student_id: str, body: ExperienceTextBody) -> ExperienceEntry:
    """직접 입력하거나 붙여 넣은 이력을 저장한다 (엑셀·마크다운 표는 파일과 같은 규칙으로 한 줄씩 정리)."""
    _require_student(student_id)
    text = "\n".join(normalize_experience_text(body.text))[: materials.MAX_EXPERIENCE_CHARS].strip()
    if not text:
        raise HTTPException(status_code=422, detail="저장할 내용이 없어요.")
    try:
        row = materials.add_experience_file(student_id, (body.name or "").strip() or "직접 입력한 이력", "text", text)
    except materials.MaterialsLimit as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    return _entry(row)


@router.put("/experience-files/{file_id}", response_model=ExperienceEntry)
def put_experience_file(student_id: str, body: ExperienceUpdateBody, file_id: int) -> ExperienceEntry:
    """이름이나 글을 고친다. 개인정보 줄을 지우는 용도이고, 글은 비울 수 없다 (자료를 없애려면 삭제)."""
    _require_student(student_id)
    if body.text is not None and not body.text.strip():
        raise HTTPException(status_code=422, detail="글이 비어 있어요. 자료를 없애려면 삭제해 주세요.")
    try:
        row = materials.update_experience_file(
            student_id, file_id, body.name.strip() if body.name is not None and body.name.strip() else None,
            body.text.strip() if body.text is not None else None,
        )
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
    if row is None:
        raise HTTPException(status_code=404, detail="이력 자료를 찾을 수 없어요.")
    return _entry(row)


@router.delete("/experience-files/{file_id}", status_code=204)
def delete_experience_file(student_id: str, file_id: int) -> None:
    """이력 자료를 지운다. 이미 없어도 같은 결과다."""
    _require_student(student_id)
    try:
        materials.remove_experience_file(student_id, file_id)
    except materials.MaterialsUnavailable as exc:
        raise _unavailable(exc) from exc
