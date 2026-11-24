from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, RedirectResponse

from app.models import Scholarship
from app.services.scholarships import get_scholarship

router = APIRouter(prefix="/scholarships", tags=["scholarships"])
ORIGINALS_DIR = Path(__file__).resolve().parents[3] / "data" / "raw" / "originals"


@router.get("/{scholarship_id}", response_model=Scholarship)
def read_scholarship(scholarship_id: str) -> Scholarship:
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    return scholarship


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
