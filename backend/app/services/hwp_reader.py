from __future__ import annotations

import io
import re
import tempfile
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree

from hwpkit import extract_text_from_file
from olefile import OleFileIO


EXTENSIONS = {".hwp", ".hwpx"}
MAX_UNPACKED_BYTES = 50 * 1024 * 1024
MAX_ZIP_ENTRIES = 2_000
MAX_TEXT_CHARS = 100_000


class HwpReadError(ValueError):
    pass


@dataclass
class HwpContent:
    text: str
    images: list[tuple[bytes, str]]
    skipped_images: int = 0
    text_truncated: bool = False


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _paragraph_text(paragraph: ElementTree.Element) -> str:
    parts: list[str] = []

    def visit(parent: ElementTree.Element) -> None:
        for node in parent:
            name = _local(node.tag)
            if name == "p":
                continue
            if name == "t" and node.text:
                parts.append(node.text)
            elif name == "tab":
                parts.append("\t")
            elif name in {"lineBreak", "br"}:
                parts.append("\n")
            visit(node)

    visit(paragraph)
    return "".join(parts).strip()


def _section_number(name: str) -> tuple[int, str]:
    found = re.search(r"section(\d+)\.xml$", name, re.IGNORECASE)
    return (int(found.group(1)) if found else 10**9, name)


def _image_media(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def _safe_zip(data: bytes) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except (OSError, zipfile.BadZipFile) as exc:
        raise HwpReadError("올바른 HWPX 파일이 아니에요") from exc
    infos = archive.infolist()
    if len(infos) > MAX_ZIP_ENTRIES or sum(item.file_size for item in infos) > MAX_UNPACKED_BYTES:
        archive.close()
        raise HwpReadError("압축을 풀었을 때 파일이 너무 커요")
    return archive


def _read_hwpx(data: bytes) -> HwpContent:
    with _safe_zip(data) as archive:
        sections = sorted(
            (name for name in archive.namelist() if re.search(r"(?:^|/)section\d+\.xml$", name, re.IGNORECASE)),
            key=_section_number,
        )
        if not sections:
            raise HwpReadError("HWPX 본문을 찾지 못했어요")

        paragraphs: list[str] = []
        for name in sections:
            try:
                root = ElementTree.fromstring(archive.read(name))
            except ElementTree.ParseError as exc:
                raise HwpReadError("HWPX 본문 XML이 손상됐어요") from exc
            paragraphs.extend(text for node in root.iter() if _local(node.tag) == "p" and (text := _paragraph_text(node)))

        images: list[tuple[bytes, str]] = []
        skipped = 0
        for name in archive.namelist():
            if not re.search(r"(?:^|/)BinData/", name, re.IGNORECASE) or name.endswith("/"):
                continue
            image = archive.read(name)
            media = _image_media(image)
            if media:
                images.append((image, media))
            else:
                skipped += 1
    return _finish("\n".join(paragraphs), images, skipped)


def _inflate(data: bytes) -> bytes:
    for bits in (-15, zlib.MAX_WBITS):
        try:
            return zlib.decompress(data, bits)
        except zlib.error:
            pass
    return data


def _hwp_images(data: bytes) -> tuple[list[tuple[bytes, str]], int]:
    images: list[tuple[bytes, str]] = []
    skipped = 0
    try:
        with OleFileIO(io.BytesIO(data)) as ole:
            header = ole.openstream("FileHeader").read() if ole.exists("FileHeader") else b""
            compressed = len(header) >= 40 and bool(int.from_bytes(header[36:40], "little") & 1)
            for path in ole.listdir(streams=True, storages=False):
                if not path or path[0].lower() != "bindata":
                    continue
                raw = ole.openstream(path).read()
                image = _inflate(raw) if compressed else raw
                media = _image_media(image)
                if media:
                    images.append((image, media))
                else:
                    skipped += 1
    except (OSError, IOError) as exc:
        raise HwpReadError("올바른 HWP 5.x 파일이 아니에요") from exc
    return images, skipped


def _read_hwp(data: bytes) -> HwpContent:
    if not data.startswith(bytes.fromhex("d0cf11e0")):
        raise HwpReadError("올바른 HWP 5.x 파일이 아니에요")
    images, skipped = _hwp_images(data)
    try:
        with tempfile.TemporaryDirectory(prefix="ssa-hwp-") as directory:
            path = Path(directory) / "notice.hwp"
            path.write_bytes(data)
            text = extract_text_from_file(str(path))
    except Exception as exc:
        raise HwpReadError("암호가 걸렸거나 지원하지 않는 HWP 파일이에요") from exc
    return _finish(text, images, skipped)


def _finish(text: str, images: list[tuple[bytes, str]], skipped: int) -> HwpContent:
    clean = text.replace("\x00", "").strip()
    truncated = len(clean) > MAX_TEXT_CHARS
    clean = clean[:MAX_TEXT_CHARS]
    if not clean and not images:
        raise HwpReadError("읽을 수 있는 글이나 이미지가 없어요")
    return HwpContent(text=clean, images=images, skipped_images=skipped, text_truncated=truncated)


def read(name: str, data: bytes) -> HwpContent:
    suffix = Path(name).suffix.lower()
    try:
        if suffix == ".hwpx":
            return _read_hwpx(data)
        if suffix == ".hwp":
            return _read_hwp(data)
        raise HwpReadError("지원하지 않는 한글 파일이에요")
    except HwpReadError:
        raise
    except (OSError, ValueError, KeyError, RuntimeError, zipfile.BadZipFile) as exc:
        raise HwpReadError("한글 파일 구조가 손상됐어요") from exc
