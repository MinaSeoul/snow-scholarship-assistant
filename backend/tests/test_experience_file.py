"""경험 목록 파일 → 텍스트 변환 테스트 (AI 호출 없음)

담당: ③ SNOWCHAT
"""
import io

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.experience_file import ExperienceFileError, convert_experience_file

client = TestClient(app)


def xlsx_bytes(sheets: dict[str, list[list]]) -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    wb.remove(wb.active)
    for name, rows in sheets.items():
        ws = wb.create_sheet(name)
        for row in rows:
            ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_xlsx_rows_become_pipe_lines_and_skip_empty():
    data = xlsx_bytes({"경험": [["기간", "활동", "역할"], ["2025.03~12", "본당 청년회", "총무"], [None, None, None], ["2025.09", "학과 학술제", None]]})
    out = convert_experience_file("내경험.xlsx", data, 4000)
    assert out.text == "기간 | 활동 | 역할\n2025.03~12 | 본당 청년회 | 총무\n2025.09 | 학과 학술제"
    assert out.kind == "xlsx" and not out.truncated


def test_xlsx_multiple_sheets_get_sheet_names():
    data = xlsx_bytes({"교내": [["학술제", "발표"]], "교외": [["청년회", "총무"]]})
    assert convert_experience_file("a.xlsx", data, 4000).text == "[교내]\n학술제 | 발표\n[교외]\n청년회 | 총무"


def test_csv_utf8_and_cp949():
    text = "활동,역할\n청년회,총무\n"
    assert convert_experience_file("a.csv", text.encode("utf-8-sig"), 4000).text == "활동 | 역할\n청년회 | 총무"
    assert convert_experience_file("a.csv", text.encode("cp949"), 4000).text == "활동 | 역할\n청년회 | 총무"


def test_notion_markdown_table_kept():
    md = "# 내 경험\n\n| 활동 | 역할 |\n| --- | --- |\n| 청년회 | 총무 |\n"
    out = convert_experience_file("notion.md", md.encode(), 4000)
    assert "| 청년회 | 총무 |" in out.text and out.kind == "md"


def test_truncates_at_line_boundary():
    text = "\n".join(f"{i}번째 경험 | 역할" for i in range(500))
    out = convert_experience_file("a.txt", text.encode(), 100)
    assert out.truncated and len(out.text) <= 100 and out.text.endswith("역할")


@pytest.mark.parametrize("name, data, msg", [
    ("a.xls", b"x", ".xlsx로"),
    ("a.hwp", b"x", "한글에서 PDF나 워드"),
    ("a.hwpx", b"x", "한글에서 PDF나 워드"),
    ("a.pages", b"x", "올릴 수 있어요"),
    ("a.txt", b"", "빈 파일"),
    ("a.txt", b"x" * (2 * 1024 * 1024 + 1), "2MB"),
    ("a.xlsx", b"not a zip", "열지 못했어요"),
])
def test_errors(name, data, msg):
    with pytest.raises(ExperienceFileError, match=msg):
        convert_experience_file(name, data, 4000)


def test_endpoint_converts_and_reports_errors():
    data = xlsx_bytes({"경험": [["활동", "역할"], ["청년회", "총무"]]})
    res = client.post("/feedback/experiences/convert", files={"file": ("경험.xlsx", data, "application/octet-stream")})
    assert res.status_code == 200, res.text
    assert res.json() == {"text": "활동 | 역할\n청년회 | 총무", "truncated": False, "kind": "xlsx"}
    bad = client.post("/feedback/experiences/convert", files={"file": ("a.pages", b"x", "application/octet-stream")})
    assert bad.status_code == 422 and "올릴 수 있어요" in bad.json()["detail"]
