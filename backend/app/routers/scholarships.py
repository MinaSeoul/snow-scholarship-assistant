from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import Field

from app.models import Scholarship
from app.services.scholarships import get_scholarship
from app.services.verification import read_verification

router = APIRouter(prefix="/scholarships", tags=["scholarships"])
ORIGINALS_DIR = Path(__file__).resolve().parents[3] / "data" / "raw" / "originals"


class ScholarshipDetail(Scholarship):
    """공고 + 학생에게 보여 줄 확인 시각 (공유 모델 Scholarship은 바꾸지 않고 이 응답에서만 더한다)."""

    last_verified_at: str | None = Field(
        default=None, description="장학팀이 마지막으로 확인한 시각(+09:00). 승인한 적이 없으면 공고 검수일 YYYY-MM-DD"
    )
    changed_at: str | None = Field(default=None, description="승인하면서 내용이 바뀐 마지막 시각(+09:00). 바뀐 적이 없으면 null")


@router.get("/{scholarship_id}", response_model=ScholarshipDetail)
def read_scholarship(scholarship_id: str) -> ScholarshipDetail:
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    last, changed = read_verification(scholarship)
    return ScholarshipDetail.model_validate(
        {**scholarship.model_dump(by_alias=True), "last_verified_at": last, "changed_at": changed}
    )


@router.get("/{scholarship_id}/files/{filename}")
def read_scholarship_file(scholarship_id: str, filename: str, download: bool = False):
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    allowed = {Path(item).name for item in scholarship.raw_files}
    allowed.update(Path(form.raw_file).name for form in scholarship.application.forms if form.raw_file)
    if filename != Path(filename).name or filename not in allowed:
        raise HTTPException(status_code=404, detail="등록된 원문 파일을 찾을 수 없습니다.")
    target = ORIGINALS_DIR / filename
    if target.is_file():
        return FileResponse(target, media_type="application/pdf", filename=filename if download else None)
    source_url = (scholarship.source_url or "").split(" | ")[0].strip()
    if source_url:
        return RedirectResponse(source_url)
    raise HTTPException(status_code=404, detail="배포 서버에 원문 파일이 없습니다.")
