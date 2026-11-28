"""경험 목록 파일 → 텍스트 변환 (지원서 소재 찾기)

학생이 정리해 둔 경험 파일(엑셀·CSV·노션 마크다운·텍스트·워드·PDF)을 챗봇에 넣을 텍스트로 바꾼다.
- AI를 부르지 않는다. 파일은 메모리에서만 읽고 저장하지 않는다.
- 결과는 화면의 경험 목록 입력칸에 채워져, 학생이 개인정보 줄을 지우고 확인한 뒤 /feedback/coach의 experiences로 보낸다.
- 표는 한 행을 "칸 | 칸 | 칸" 한 줄로 만든다 (엑셀에서 복사해 붙여 넣을 때와 같은 모양).

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from pathlib import PurePath

MAX_FILE_BYTES = 2 * 1024 * 1024
SUPPORTED = (".xlsx", ".csv", ".tsv", ".md", ".txt", ".docx", ".pdf")


class ExperienceFileError(ValueError):
    """학생에게 그대로 보여 줄 수 있는 문장을 담는다."""


@dataclass(frozen=True)
class ConvertedText:
    text: str
    truncated: bool
    kind: str


def _row(cells) -> str:
    values = []
    for c in cells:
        if c is None:
            continue
        v = str(c).replace("\r\n", " ").replace("\n", " ").strip()
        if v:
            values.append(v)
    return " | ".join(values)


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp949"):  # 엑셀에서 'CSV로 저장'하면 CP949인 경우가 많다
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ExperienceFileError("파일 글자를 읽지 못했어요. UTF-8로 저장해 다시 올려 주세요.")


def _xlsx(data: bytes) -> list[str]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover - 배포 이미지에는 설치됨
        raise ExperienceFileError("엑셀 파일을 읽을 수 없어요. 셀을 복사해 붙여 넣어 주세요.") from exc
    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ExperienceFileError("엑셀 파일을 열지 못했어요. .xlsx로 다시 저장해 올려 주세요.") from exc
    lines: list[str] = []
    sheets = wb.worksheets
    for ws in sheets:
        rows = [r for r in (_row(row) for row in ws.iter_rows(values_only=True)) if r]
        if not rows:
            continue
        if len(sheets) > 1:
            lines.append(f"[{ws.title}]")
        lines += rows
    wb.close()
    return lines


def _delimited(data: bytes, delimiter: str) -> list[str]:
    reader = csv.reader(io.StringIO(_decode(data)), delimiter=delimiter)
    return [r for r in (_row(row) for row in reader) if r]


def _docx(data: bytes) -> list[str]:
    try:
        from docx import Document
        doc = Document(io.BytesIO(data))
    except Exception as exc:
        raise ExperienceFileError("워드 파일을 열지 못했어요. .docx로 다시 저장해 올려 주세요.") from exc
    lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        lines += [r for r in (_row(c.text for c in row.cells) for row in table.rows) if r]
    return lines


def _pdf(data: bytes) -> list[str]:
    try:
        import pymupdf
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise ExperienceFileError("PDF 파일을 열지 못했어요.") from exc
    lines = [ln.strip() for page in doc for ln in page.get_text().splitlines() if ln.strip()]
    doc.close()
    if not lines:
        raise ExperienceFileError("PDF에서 글자를 찾지 못했어요. 스캔한 이미지 PDF는 읽을 수 없어요.")
    return lines


def convert_experience_file(filename: str, data: bytes, max_chars: int) -> ConvertedText:
    """파일 이름의 확장자로 형식을 정해 텍스트로 바꾼다. 실패하면 ExperienceFileError."""
    ext = PurePath(filename or "").suffix.lower()
    if ext == ".xls":
        raise ExperienceFileError("옛 엑셀(.xls)은 읽을 수 없어요. .xlsx로 저장해 다시 올려 주세요.")
    if ext in (".hwp", ".hwpx"):
        raise ExperienceFileError("한글 파일은 읽을 수 없어요. 한글에서 PDF나 워드(.docx)로 저장해 올리거나, 내용을 복사해 붙여 넣어 주세요.")
    if ext not in SUPPORTED:
        raise ExperienceFileError("엑셀(.xlsx), CSV, 마크다운(.md), 텍스트(.txt), 워드(.docx), PDF만 올릴 수 있어요.")
    if len(data) > MAX_FILE_BYTES:
        raise ExperienceFileError("파일이 2MB보다 커요. 경험 목록 부분만 따로 저장해 올려 주세요.")
    if not data:
        raise ExperienceFileError("빈 파일이에요.")

    if ext == ".xlsx":
        lines = _xlsx(data)
    elif ext in (".csv", ".tsv"):
        lines = _delimited(data, "\t" if ext == ".tsv" else ",")
    elif ext == ".docx":
        lines = _docx(data)
    elif ext == ".pdf":
        lines = _pdf(data)
    else:  # .md, .txt: 노션 마크다운 표(| a | b |)도 그대로 읽힌다
        lines = [ln.rstrip() for ln in _decode(data).splitlines() if ln.strip()]

    text = "\n".join(lines).strip()
    if not text:
        raise ExperienceFileError("파일에서 경험 내용을 찾지 못했어요.")
    truncated = len(text) > max_chars
    if truncated:
        cut = text[:max_chars]
        text = cut[: cut.rfind("\n")] if "\n" in cut else cut  # 줄 중간에서 자르지 않는다
    return ConvertedText(text=text, truncated=truncated, kind=ext.lstrip("."))
