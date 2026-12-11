"""공고 데이터가 가리키는 원문 파일 이름과 실제 파일의 일치를 지키는 테스트

- 데이터 검사(어디서나 실행): 공고가 가리키는 첨부 이름의 확장자를 서버가 지원하고, 근거 문구가 가리키는 파일이 첨부 목록에 있다.
  공고 데이터의 파일 이름을 실제 확장자(.hwp·.docx 등)로 고쳐 둔 뒤에 옛 이름(.pdf)이 다시 들어오는 일을 막는다.
- 파일 검사(`data/raw/originals/`에 팀 드라이브 파일이 모두 있을 때만 실행): 가리키는 파일이 모두 있고, 서버가 내려주며, 내용이 확장자와 맞는다.

담당: ① 백엔드·판정
"""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import notice_files
from app.services.scholarships import load_scholarships_from_files

client = TestClient(app)

SCHOLARSHIPS = load_scholarships_from_files().items
REFERENCED = sorted({name for s in SCHOLARSHIPS for name in notice_files._original_names(s)})
ORIGINALS_DIR = notice_files.ORIGINALS_DIR
ALL_ON_DISK = bool(REFERENCED) and all((ORIGINALS_DIR / name).is_file() for name in REFERENCED)
needs_all_files = pytest.mark.skipif(not ALL_ON_DISK, reason="원문 파일이 모두 있는 환경이 아님 (배포 서버 등)")

# 서버가 확장자로 내용을 검사하는 형식과, 파일 첫 바이트(서명)
SIGNATURES = {
    ".pdf": [b"%PDF"],
    ".hwp": [bytes.fromhex("d0cf11e0")],
    ".doc": [bytes.fromhex("d0cf11e0")],
    ".xls": [bytes.fromhex("d0cf11e0")],
    ".docx": [b"PK"],
    ".xlsx": [b"PK"],
    ".hwpx": [b"PK"],
}


def test_data_references_some_original_files():
    assert len(REFERENCED) >= 50  # 공고 31건의 공고문·안내문·양식


@pytest.mark.parametrize("name", REFERENCED)
def test_every_referenced_file_has_a_supported_extension(name):
    assert Path(name).suffix.lower() in notice_files.MEDIA_TYPES, f"{name}: 서버가 받지 않는 확장자"


@pytest.mark.parametrize("scholarship", SCHOLARSHIPS, ids=lambda s: s.id)
def test_evidence_files_are_in_the_attachment_list(scholarship):
    """조건 근거가 가리키는 파일이 그 공고의 첨부 목록에 없으면 화면의 근거 링크가 사라진다."""
    names = set(notice_files._original_names(scholarship))
    missing = {Path(c.file).name for c in scholarship.conditions if c.file and Path(c.file).name not in names}
    assert not missing, f"{scholarship.id}: 근거 파일이 첨부 목록에 없음 {sorted(missing)}"


@needs_all_files
@pytest.mark.parametrize("name", REFERENCED)
def test_every_referenced_file_is_served_and_matches_its_extension(name):
    scholarship_id = next(s.id for s in SCHOLARSHIPS if name in notice_files._original_names(s))
    opened = client.get(f"/scholarships/{scholarship_id}/files/{name}")
    downloaded = client.get(f"/scholarships/{scholarship_id}/files/{name}?download=true")
    for response in (opened, downloaded):
        assert response.status_code == 200, f"{name}: {response.status_code}"
        assert response.content, f"{name}: 빈 파일"
        assert response.headers["content-type"] == notice_files.media_type(name)
    ext = Path(name).suffix.lower()
    if ext in SIGNATURES:
        assert any(opened.content.startswith(sig) for sig in SIGNATURES[ext]), f"{name}: 내용이 {ext} 형식이 아님"
    # 브라우저에서 바로 여는 형식(PDF·이미지·txt)만 inline, 나머지와 ?download=true는 내려받기
    assert ("inline" in opened.headers["content-disposition"]) == notice_files.opens_inline(name)
    assert "attachment" in downloaded.headers["content-disposition"]
