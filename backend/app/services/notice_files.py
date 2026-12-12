from __future__ import annotations

import logging
import re
import unicodedata
from pathlib import Path

from pydantic import BaseModel, Field

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import Scholarship
from app.services.admin import _engine, _now
from app.snowchat.messages import source_label

log = logging.getLogger("ssa.files")

ORIGINALS_DIR = Path(__file__).resolve().parents[3] / "data" / "raw" / "originals"
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_FILES = 10

MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".hwp": "application/x-hwp",
    ".hwpx": "application/hwp+zip",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".zip": "application/zip",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
}
# 브라우저에서 바로 여는 형식. 텍스트는 .txt만 (nosniff 헤더와 text/plain이라 스크립트로 실행되지 않는다). .md·.csv는 내려받는다.
_INLINE = {".pdf", ".png", ".jpg", ".jpeg", ".txt"}
_MAGIC = {".pdf": b"%PDF", ".png": b"\x89PNG", ".jpg": b"\xff\xd8", ".jpeg": b"\xff\xd8"}


class FileError(ValueError):
    pass


class Attachment(BaseModel):
    name: str = Field(description="파일 이름. 주소는 /scholarships/{id}/files/{name}")
    label: str = Field(description="화면에 보일 이름")
    size: int | None = None
    available: bool = Field(description="서버에 파일이 있어 바로 열 수 있으면 true")
    inline: bool = Field(description="브라우저에서 바로 열리면 true (PDF·이미지), 내려받는 파일이면 false")
    file_id: int | None = Field(default=None, description="관리자가 올린 파일의 id (지울 때 씀). 원문 파일이면 null")


def _ext(name: str) -> str:
    return Path(name).suffix.lower()


def media_type(name: str) -> str:
    return MEDIA_TYPES.get(_ext(name), "application/octet-stream")


def opens_inline(name: str) -> bool:
    return _ext(name) in _INLINE


def clean_name(filename: str) -> str:
    name = unicodedata.normalize("NFC", filename).replace("\\", "/").rsplit("/", 1)[-1]
    name = re.sub(r'[\x00-\x1f<>:"|?*#%]', "_", name).strip(" .")
    stem, ext = Path(name).stem, Path(name).suffix
    return f"{stem[:100]}{ext}"


def validate(files: list[tuple[str, bytes]], taken: set[str]) -> list[tuple[str, bytes]]:
    if len(files) + len(taken) > MAX_FILES:
        raise FileError(f"첨부 파일은 공고 하나에 {MAX_FILES}개까지 올릴 수 있어요")
    used = set(taken)
    result: list[tuple[str, bytes]] = []
    for filename, data in files:
        name = clean_name(filename)
        ext = _ext(name)
        if ext not in MEDIA_TYPES:
            raise FileError(f"{name or '파일'}: 올릴 수 없는 형식이에요 (PDF·이미지·한글·워드·엑셀·파워포인트·텍스트·CSV·ZIP만 가능)")
        if not data:
            raise FileError(f"{name}: 빈 파일이에요")
        if len(data) > MAX_FILE_BYTES:
            raise FileError(f"{name}: 파일이 {MAX_FILE_BYTES // 1024 // 1024}MB보다 커요")
        if ext in _MAGIC and not data.startswith(_MAGIC[ext]):
            raise FileError(f"{name}: 파일 내용이 확장자({ext})와 달라요")
        unique, n = name, 2
        while unique in used:
            unique, n = f"{Path(name).stem} ({n}){Path(name).suffix}", n + 1
        used.add(unique)
        result.append((unique, data))
    return result


def _uploaded(scholarship_id: str) -> list[dict]:
    if not db_enabled():
        return []
    try:
        return repository.list_files(get_engine(), scholarship_id)
    except Exception:
        log.exception("첨부파일 목록을 읽지 못했어요")
        return []


def _original_names(s: Scholarship) -> list[str]:
    paths = [*s.raw_files, *(f.raw_file for f in s.application.forms if f.raw_file)]
    return list(dict.fromkeys(Path(p).name for p in paths))


def _stored_name(name: str, originals: list[str], uploaded: set[str]) -> str | None:
    if name in uploaded:
        return name
    if name not in originals:
        return None
    pdf = f"{Path(name).stem}.pdf"
    if (ORIGINALS_DIR / name).is_file():
        return name
    return pdf if pdf in uploaded or (ORIGINALS_DIR / pdf).is_file() else None


def stored_name(s: Scholarship, name: str) -> str:
    return _stored_name(name, _original_names(s), {f["name"] for f in _uploaded(s.id)}) or name


def list_attachments(s: Scholarship) -> list[Attachment]:
    uploads = {f["name"]: f for f in _uploaded(s.id)}
    originals = _original_names(s)
    form_names = {Path(f.raw_file).name: f.name for f in s.application.forms if f.raw_file}
    result: list[Attachment] = []
    stored = {name: _stored_name(name, originals, set(uploads)) for name in originals}
    for name in [*originals, *(n for n in uploads if n not in originals and n not in stored.values())]:
        actual = stored.get(name) or name
        upload = uploads.get(actual)
        path = ORIGINALS_DIR / actual
        on_disk = stored.get(name) is not None and path.is_file()
        result.append(Attachment(
            name=name,
            label=s.file_labels.get(name) or form_names.get(name) or (source_label(name) if name in originals else name),
            size=upload["size"] if upload else path.stat().st_size if on_disk else None,
            available=bool(upload) or on_disk,
            inline=opens_inline(actual),
            file_id=upload["id"] if upload else None,
        ))
    return result


def read(s: Scholarship, name: str) -> bytes | None:
    originals = _original_names(s)
    if db_enabled():
        try:
            data = repository.read_file(get_engine(), s.id, name)
        except Exception:
            log.exception("첨부파일을 읽지 못했어요")
            data = None
        if data is not None:
            return data
    path = ORIGINALS_DIR / name
    allowed = name in originals or any(name == f"{Path(n).stem}.pdf" for n in originals)
    return path.read_bytes() if allowed and path.is_file() else None


def upload(s: Scholarship, files: list[tuple[str, bytes]]) -> None:
    engine = _engine()
    if not files:
        raise FileError("올릴 파일을 골라 주세요")
    taken = {f["name"] for f in repository.list_files(engine, s.id)}
    repository.add_files(engine, s.id, validate(files, taken), _now())


def remove(s: Scholarship, file_id: int) -> None:
    repository.remove_file(_engine(), s.id, file_id)


def replace(s: Scholarship, name: str, filename: str, data: bytes) -> None:
    if name not in {a.name for a in list_attachments(s)}:
        raise FileError("바꿀 파일을 찾을 수 없어요")
    if _ext(clean_name(filename)) != _ext(name):
        raise FileError(f"{name}: 같은 형식({_ext(name)}) 파일로 바꿔 주세요")
    [(stored, content)] = validate([(name, data)], set())
    repository.replace_file(_engine(), s.id, stored, content, _now())


def notice_uploads(s: Scholarship) -> list[tuple[str, bytes]]:
    forms = {Path(f.raw_file).name for f in s.application.forms if f.raw_file}
    uploads = []
    for a in list_attachments(s):
        if not a.available or a.name in forms:
            continue
        actual = stored_name(s, a.name)
        data = read(s, actual)
        if data:
            uploads.append((actual, data))
    return uploads[:MAX_FILES]
