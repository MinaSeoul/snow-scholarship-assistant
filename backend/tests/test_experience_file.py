"""경험 목록 파일 → 텍스트 변환 테스트 (AI 호출 없음)

담당: ③ SNOWCHAT
"""
import io

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.experience_file import ExperienceFileError, convert_experience_file, normalize_experience_text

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


def test_notion_markdown_table_becomes_pipe_lines():
    md = "# 내 경험\n\n| 활동 | 역할 |\n| --- | --- |\n| 청년회 | 총무 |\n"
    out = convert_experience_file("notion.md", md.encode(), 4000)
    assert out.text == "# 내 경험\n활동 | 역할\n청년회 | 총무" and out.kind == "md"


# ---------- 입력 인식: 엑셀 복사·마크다운 표 (AI 호출 없음) ----------

def lines(text: str) -> str:
    return "\n".join(normalize_experience_text(text))


def test_excel_paste_tab_table():
    assert lines("기간\t활동\t역할\n2025.03~12\t본당 청년회\t총무\n2025.09\t학과 학술제\t발표") == (
        "기간 | 활동 | 역할\n2025.03~12 | 본당 청년회 | 총무\n2025.09 | 학과 학술제 | 발표")


def test_empty_cells_keep_their_column():
    # 가운데 칸이 비어도 뒤 칸이 앞 열로 당겨지지 않는다. 끝의 빈 칸은 버린다
    assert lines("기간\t활동\t역할\n2025\t\t총무\n2025.09\t학술제\t") == "기간 | 활동 | 역할\n2025 | - | 총무\n2025.09 | 학술제"
    assert lines("\t활동\n\t") == "- | 활동"


def test_excel_quoted_multiline_cell_stays_one_row():
    pasted = '기간\t활동\t내용\n2025.03\t청년회\t"행사 기획\n예산 관리"\n2025.09\t학술제\t발표'
    assert lines(pasted) == "기간 | 활동 | 내용\n2025.03 | 청년회 | 행사 기획 예산 관리\n2025.09 | 학술제 | 발표"


def test_unbalanced_quote_does_not_swallow_the_rest():
    # 칸 맨 앞의 따옴표가 닫히지 않으면 csv가 뒤 줄을 모두 한 칸으로 삼키므로, 줄 단위로 읽는다
    assert lines('청년회\t"우수 활동\n학술제\t발표\n봉사\t40시간') == '청년회 | "우수 활동\n학술제 | 발표\n봉사 | 40시간'


def test_markdown_table_drops_separator_and_outer_pipes():
    md = "| 기간 | 활동 | 역할 |\n| --- | --- | --- |\n| 2025.03~12 | 본당 청년회 | 총무 |\n| 2025.09 | 학과 학술제 | 발표 |"
    assert lines(md) == "기간 | 활동 | 역할\n2025.03~12 | 본당 청년회 | 총무\n2025.09 | 학과 학술제 | 발표"


def test_markdown_table_alignment_row_and_no_outer_pipes():
    assert lines("기간 | 활동 | 역할\n:--- | :---: | ---:\n2025.03~12 | 본당 청년회 | 총무") == (
        "기간 | 활동 | 역할\n2025.03~12 | 본당 청년회 | 총무")
    assert lines("|---|---|\n| 청년회 | 총무 |") == "청년회 | 총무"


def test_markdown_table_empty_cell_and_br():
    assert lines("| 활동 | 내용 | 비고 |\n|---|---|---|\n| 청년회 | 행사 기획<br>예산 관리 | |\n| 학술제 | | 발표 |") == (
        "활동 | 내용 | 비고\n청년회 | 행사 기획 예산 관리\n학술제 | - | 발표")


def test_plain_lists_and_blank_lines_unchanged():
    assert lines("- 2025 본당 청년회 총무\r\n\r\n* 봉사 40시간 \n---\n# 교외") == "- 2025 본당 청년회 총무\n* 봉사 40시간\n# 교외"
    assert lines("  \n ") == ""


def test_csv_and_xlsx_empty_middle_cell_kept():
    assert convert_experience_file("a.csv", "기간,활동,역할\n2025,,총무\n2025.09,학술제,".encode("utf-8-sig"), 4000).text == (
        "기간 | 활동 | 역할\n2025 | - | 총무\n2025.09 | 학술제")
    data = xlsx_bytes({"경험": [["기간", "활동", "역할"], ["2025", None, "총무"]]})
    assert convert_experience_file("a.xlsx", data, 4000).text == "기간 | 활동 | 역할\n2025 | - | 총무"


def test_csv_multiline_cell_becomes_one_line():
    csv_text = '활동,내용\n청년회,"행사 기획\n예산 관리"\n학술제,발표'
    assert convert_experience_file("a.csv", csv_text.encode("utf-8-sig"), 4000).text == "활동 | 내용\n청년회 | 행사 기획 예산 관리\n학술제 | 발표"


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
