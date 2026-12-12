import unicodedata
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Response
from pydantic import Field

from app.models import Scholarship
from app.services import notice_files
from app.services.notice_files import Attachment
from app.services.scholarships import get_scholarship
from app.services.verification import read_verification

router = APIRouter(prefix="/scholarships", tags=["scholarships"])


class ScholarshipDetail(Scholarship):
    """공고 + 학생에게 보여 줄 확인 시각 (공유 모델 Scholarship은 바꾸지 않고 이 응답에서만 더한다)."""

    last_verified_at: str | None = Field(
        default=None, description="장학팀이 마지막으로 확인한 시각(+09:00). 승인한 적이 없으면 공고 검수일 YYYY-MM-DD"
    )
    changed_at: str | None = Field(default=None, description="승인하면서 내용이 바뀐 마지막 시각(+09:00). 바뀐 적이 없으면 null")
    attachments: list[Attachment] = Field(default_factory=list, description="공고문·양식 등 첨부파일. available이 false면 서버에 파일이 없어 열 수 없다")


@router.get("/{scholarship_id}", response_model=ScholarshipDetail)
def read_scholarship(scholarship_id: str) -> ScholarshipDetail:
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    last, changed = read_verification(scholarship)
    return ScholarshipDetail.model_validate(
        {**scholarship.model_dump(by_alias=True), "last_verified_at": last, "changed_at": changed,
         "attachments": notice_files.list_attachments(scholarship)}
    )


def file_response(scholarship: Scholarship, filename: str, download: bool) -> Response:
    name = notice_files.stored_name(scholarship, unicodedata.normalize("NFC", filename))
    data = notice_files.read(scholarship, name)
    if data is None:
        raise HTTPException(status_code=404, detail="첨부 파일을 찾을 수 없어요. 공고 원문에서 확인해 주세요.")
    inline = notice_files.opens_inline(name) and not download
    return Response(data, media_type=notice_files.media_type(name), headers={
        "Content-Disposition": f"{'inline' if inline else 'attachment'}; filename*=UTF-8''{quote(name)}",
        "X-Content-Type-Options": "nosniff",
    })


@router.get("/{scholarship_id}/files/{filename}")
def read_scholarship_file(scholarship_id: str, filename: str, download: bool = False):
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    return file_response(scholarship, filename, download)
