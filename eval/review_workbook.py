"""검수표 엑셀: 판정 규칙 · 지원 가능 · 판정 표본 · 추출 차이를 한 파일에서 검수한다."""
import argparse
import csv
import json
import shutil
from collections import Counter
from pathlib import Path
from urllib.parse import quote

from openpyxl import Workbook, load_workbook
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

import eval_judge
from app.services.condition_links import LINKS_PATH, effective_conditions, load_groups, load_links, uncertain_values
from app.services.judge import judge
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship

ROOT = eval_judge.ROOT
WORKBOOK = ROOT / "eval" / "review" / "review_workbook.xlsx"
EXTRACTION_REVIEW = ROOT / "eval" / "gold" / "extraction_review.csv"
DRAFT_SOURCE = "c3d1c6a:data/staging"
PDF_DIR_FROM_WORKBOOK = "../../data/raw/originals"
API_BASE = "http://localhost:8000"

RESULTS = ["미검수", "정확", "수정 필요", "추가 확인"]
STATUS_KO = {"eligible": "지원 가능", "needs_check": "확인 필요", "ineligible": "미충족"}
STATUS_EN = {v: k for k, v in STATUS_KO.items()}
TYPE_KO = {"required": "필수", "exclude": "제외", "preferred": "우대"}

SHEET_RULES, SHEET_ELIGIBLE, SHEET_SAMPLE, SHEET_EXTRACT, SHEET_GUIDE = (
    "① 판정 규칙", "② 자동 판정 조건 충족 (최종 확인 필요)", "③ 판정 표본", "④ 추출 차이", "안내")
LEGACY_SHEETS = ("② 자동 조건 충족",)
LEGACY_KEYS = {"group|EX-2026-005|3,5,6": "group|EX-2026-005|3,5"}

FONT = "Arial"
HEADER_FILL = PatternFill("solid", fgColor="1F3864")
INPUT_FILL = PatternFill("solid", fgColor="FFF2CC")
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
INPUT_HEADERS = {"검수 결과", "올바른 판정(수정 필요 시)", "수정 의견", "검수자", "검수일"}

EXTRACTION_NOTES = {
    "EX-2026-019": "초안은 2027-1학기 기준 '현재 3학기', 승인본은 '현재 학년 1'로 기준 시점·항목이 바뀜. 판정은 조건 연결표에서 '현재 2학기'(2026-2 기준)로 다시 바로잡음.",
    "EX-2026-021": "초안은 2027-1학기 기준 3~5학기(사람 확인), 승인본은 현재(2026-2) 기준 2~4학기 자동 판정. 대상은 같고 기준 시점과 자동 판정 여부가 바뀜.",
    "EX-2026-024": "초안의 소득 6분위 이하(자동)를 승인본은 사람 확인으로 바꿈(생활비 유형만 적용). '9학기 진학자 및 부분 등록자 제외'를 현재 8학기 이상(자동)과 부분 등록자(사람 확인)로 나눔. 판정은 조건 연결표에서 기준 시점이 불명확한 현재 8학기·10학기 이상을 확인 필요로 바로잡음(현재 9학기만 미충족).",
    "EX-2026-025": "초안은 5·6년제 예외까지 한 문장의 사람 확인 조건, 승인본은 학년 2~3 자동 판정 두 조건으로 나누고 5·6년제는 예외 조항으로 둠.",
    "IN-2026-001": "초안의 '3학년 정규학기'(사람 확인)를 승인본은 현재 학년 = 3 자동 판정으로 바꿈.",
    "IN-2026-004": "초안 '1·2·3·4학기 중 하나'와 승인본 '4학기 이하'는 같은 뜻. 표현만 바뀜.",
}


def folder(scholarship_id: str) -> str:
    return "internal" if scholarship_id.startswith("IN-") else "external"


def pdf_links(scholarship_id: str, file: str | None, page: int | None) -> tuple[str | None, str | None]:
    if not file:
        return None, None
    name = file.split("/")[-1]
    local = f"{PDF_DIR_FROM_WORKBOOK}/{name}"
    server = f"{API_BASE}/scholarships/{quote(scholarship_id)}/files/{quote(name)}" + (f"#page={page}" if page else "")
    return local, server


def cond_text(cond) -> str:
    c = cond if isinstance(cond, dict) else cond.model_dump()
    judgeable = "자동" if c.get("judgeable") and c.get("op") != "manual" and c.get("field") != "other" else "사람 확인"
    exception = f" (예외: {c['exception']})" if c.get("exception") else ""
    return f"[{TYPE_KO.get(c.get('type'), c.get('type'))}·{judgeable}] {c.get('field')} {c.get('op')} {c.get('value')}{exception}"


def evidence_line(index: int, cond) -> str:
    return f"#{index} [{TYPE_KO.get(cond.type, cond.type)}] {' '.join(cond.evidence.split())} (p.{cond.page or '?'}, {cond.file or '원문'})"


def student_info(student) -> str:
    def v(x, unit=""):
        return "정보 없음" if x is None else f"{x}{unit}"
    income = "정보 없음" if student.income_bracket in (None, 11) else f"{student.income_bracket}구간"
    majors = ", ".join(student.majors or []) or "정보 없음"
    return "\n".join([
        student.scenario_description or "",
        f"소속: {v(student.college)} {v(student.department)} / 전공 {majors} / 계열 {', '.join(student.academic_fields or []) or '정보 없음'}",
        f"학적: {student.degree} {student.enrollment_status} {v(student.current_year, '학년')} {v(student.current_semester, '학기')} (이수 {v(student.completed_semesters, '학기')}) / 입학 {student.admission_type}",
        f"성적: 전체 {v(student.gpa_total)} · 직전 {v(student.gpa_prev)} · 직전 이수 {v(student.prev_semester_credits, '학점')}",
        f"경제·특수: 소득 {income} / 특수 자격 {', '.join(student.special_status or []) or '없음'}",
        f"기타: 국적 {v(student.nationality)} / 거주 {v(student.residence_region)} / 수업연한 {v(student.program_length_years, '년')}",
    ])


def rule_rows() -> list[dict]:
    rows = []
    for (sid, index), link in sorted(load_links().items()):
        sch = get_scholarship(sid)
        original = sch.conditions[index]
        if link.action == "manual":
            kind, rule = "확인 필요로 낮춤", "사람 확인(확인 필요)으로 판정"
        else:
            kind = "비교 방식 수정" if original.judgeable and original.op != "manual" and original.field != "other" else "사람 확인 → 프로필 연결"
            exception = link.exception or original.exception
            rule = f"{link.field} {link.op} {link.value}" + (f" (예외: {exception})" if exception else "")
        uncertain = ", ".join(map(str, link.uncertain_values)) if link.uncertain_values else ""
        local, server = pdf_links(sid, original.file, original.page)
        rows.append({
            "key": f"link|{sid}|{index}", "구분": kind, "공고 ID": sid, "공고명": sch.name, "조건 순서": f"#{index}",
            "원문 조건": " ".join(original.evidence.split()), "승인본 조건(공고 파일)": cond_text(original),
            "시스템 판정 규칙": rule, "해석 필요 값(확인 필요로 판정)": uncertain or "-",
            "판단 근거": link.rationale, "_local": local, "_server": server,
            "_saved_reviewed": link.reviewed,
        })
    for sid, groups in sorted(load_groups().items()):
        sch = get_scholarship(sid)
        for group in groups:
            conds = [sch.conditions[i] for i in group.condition_indexes]
            local, server = pdf_links(sid, conds[0].file, conds[0].page)
            rows.append({
                "key": f"group|{sid}|{','.join(map(str, group.condition_indexes))}", "구분": "택일 묶음", "공고 ID": sid,
                "공고명": sch.name, "조건 순서": ", ".join(f"#{i}" for i in group.condition_indexes),
                "원문 조건": "\n".join(evidence_line(i, c) for i, c in zip(group.condition_indexes, conds)),
                "승인본 조건(공고 파일)": "\n".join(f"#{i} {cond_text(c)}" for i, c in zip(group.condition_indexes, conds)),
                "시스템 판정 규칙": f"택일: {', '.join(f'#{i}' for i in group.condition_indexes)} 중 하나만 충족하면 나머지는 판정 제외",
                "해석 필요 값(확인 필요로 판정)": "-",
                "판단 근거": group.rationale, "_local": local, "_server": server, "_saved_reviewed": group.reviewed,
            })
    return rows


def judge_rows(kind: str) -> list[dict]:
    with eval_judge.REVIEW_SHEET.open(encoding="utf-8-sig", newline="") as file:
        source = [row for row in csv.DictReader(file) if row["검수구분"] == kind]
    rows = []
    for row in source:
        student, sch = get_student(row["student_id"]), get_scholarship(row["scholarship_id"])
        result = judge(student, sch, student_id=student.student_id)
        decisive = next((r for r in result.reasons if r.result != "met" and not r.waived and r.type != "preferred"), None)
        first = decisive or next((r for r in result.reasons if r.evidence and r.evidence.file), None)
        ev = first.evidence if first else None
        local, server = pdf_links(sch.id, ev.file if ev else None, ev.page if ev else None)
        rows.append({
            "key": f"{student.student_id}|{sch.id}", "공고 ID": sch.id, "공고명": sch.name, "학생 ID": student.student_id,
            "학생 정보": student_info(student),
            "원문 조건": "\n".join(evidence_line(i, c) for i, c in enumerate(sch.conditions)),
            "시스템 판정 결과": STATUS_KO[result.status], "판정 유형": row["판정유형"], "판정 방식": row["판정 방식"],
            "판단 근거": row["핵심 근거"] if kind == "표본" else row["전체 판정 근거"],
            "전체 판정 근거": row["전체 판정 근거"], "원문 파일": row["원문 파일"],
            "_local": local, "_server": server, "_csv": row,
        })
    return rows


def actual_rules(sid: str, approved: list[dict], targets: list[dict]) -> str:
    sch = get_scholarship(sid)
    effective = effective_conditions(sch)
    uncertain = uncertain_values(sch)
    lines = []
    for target in targets:
        index = next(i for i, c in enumerate(approved) if c is target)
        text = f"#{index} {cond_text(effective[index])}"
        if effective[index].model_dump() != sch.conditions[index].model_dump():
            text += " ← 연결표로 바뀜"
        if index in uncertain:
            text += f" · 해석 필요 값(확인 필요): {', '.join(map(str, uncertain[index]))}"
        lines.append(text if effective[index].model_dump() != sch.conditions[index].model_dump() or index in uncertain
                     else f"#{index} (승인본과 같음)")
    return "\n".join(lines) or "(없음)"


def extraction_rows() -> list[dict]:
    import eval_extraction
    gold = eval_extraction.load(eval_extraction.DEFAULT_GOLD)
    drafts = eval_extraction.load_from_git(DRAFT_SOURCE)
    rows = []
    for sid in sorted(set(gold) & set(drafts)):
        g, d = gold[sid], drafts[sid]
        gk = Counter(eval_extraction.condition_key(c) for c in g["conditions"])
        dk = Counter(eval_extraction.condition_key(c) for c in d["conditions"])
        if gk == dk:
            continue
        gmap = {eval_extraction.condition_key(c): c for c in g["conditions"]}
        dmap = {eval_extraction.condition_key(c): c for c in d["conditions"]}
        approved_only = [gmap[k] for k in (gk - dk).elements()]
        draft_only = [dmap[k] for k in (dk - gk).elements()]
        evidences = []
        for c in draft_only + approved_only:
            text = f"{' '.join(c['evidence'].split())} (p.{c.get('page') or '?'}, {c.get('file') or '원문'})"
            if text not in evidences:
                evidences.append(text)
        first = (approved_only or draft_only)[0]
        local, server = pdf_links(sid, first.get("file"), first.get("page"))
        rows.append({
            "key": f"extract|{sid}", "공고 ID": sid, "공고명": g["name"], "원문 조건": "\n".join(evidences),
            "초안 조건(LLM 추출)": "\n".join(cond_text(c) for c in draft_only) or "(없음)",
            "승인본 조건(공고 파일)": "\n".join(cond_text(c) for c in approved_only) or "(없음)",
            "실제 판정 조건(연결표 반영)": actual_rules(sid, g["conditions"], approved_only),
            "판단 근거": EXTRACTION_NOTES.get(sid, "초안과 승인본의 조건이 다름. 원문과 대조 필요."),
            "_local": local, "_server": server,
        })
    return rows


def saved_reviews(path: Path = WORKBOOK) -> dict[str, dict]:
    saved: dict[str, dict] = {}
    if not path.exists():
        return saved
    wb = load_workbook(path)
    for name in (SHEET_RULES, SHEET_ELIGIBLE, *LEGACY_SHEETS, SHEET_SAMPLE, SHEET_EXTRACT):
        if name not in wb.sheetnames:
            continue
        ws = wb[name]
        headers = [c.value for c in ws[1]]
        if "키" not in headers:
            continue
        for values in ws.iter_rows(min_row=2, values_only=True):
            row = dict(zip(headers, values))
            if row.get("키"):
                saved[LEGACY_KEYS.get(row["키"], row["키"])] = {h: row.get(h) for h in INPUT_HEADERS if h in row}
    return saved


def csv_review_to_inputs(csv_row: dict) -> dict:
    done = csv_row.get("reviewed", "").strip().lower() in {"true", "1", "yes", "y"}
    status = csv_row.get("reviewed_status", "").strip()
    result = "미검수"
    correct = None
    if done and status:
        if status == csv_row.get("auto_status"):
            result = "정확"
        else:
            result, correct = "수정 필요", STATUS_KO.get(status)
    note = csv_row.get("review_note") or None
    if note and result == "미검수" and note.startswith("[추가 확인]"):
        result = "추가 확인"
    return {"검수 결과": result, "올바른 판정(수정 필요 시)": correct, "수정 의견": note,
            "검수자": csv_row.get("검수자") or None, "검수일": csv_row.get("검수일") or None}


def write_sheet(wb, name: str, columns: list[tuple[str, int]], rows: list[dict], saved: dict, defaults) -> str:
    ws = wb.create_sheet(name)
    headers = [h for h, _ in columns] + ["키"]
    ws.append(headers)
    for col, (header, width) in enumerate(columns, start=1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.column_dimensions[get_column_letter(len(headers))].width = 12
    for i, cell in enumerate(ws[1], start=1):
        cell.font = Font(name=FONT, bold=True, color="FFFFFF" if headers[i - 1] not in INPUT_HEADERS else "000000")
        cell.fill = INPUT_FILL if headers[i - 1] in INPUT_HEADERS else HEADER_FILL
        cell.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        cell.border = BORDER

    for number, row in enumerate(rows, start=1):
        inputs = {"검수 결과": "미검수", **defaults(row)}
        inputs.update({k: v for k, v in saved.get(row["key"], {}).items() if v not in (None, "")})
        values = []
        for header in headers:
            if header == "No":
                values.append(number)
            elif header == "키":
                values.append(row["key"])
            elif header == "원문 PDF":
                values.append(row["_local"].split("/")[-1] if row.get("_local") else "(원문 파일 없음)")
            elif header == "원문 열기(서버·해당 쪽)":
                values.append("열기" if row.get("_server") else "")
            elif header in INPUT_HEADERS:
                values.append(inputs.get(header))
            else:
                values.append(row.get(header))
        ws.append(values)
        r = ws.max_row
        for c, header in enumerate(headers, start=1):
            cell = ws.cell(row=r, column=c)
            cell.font = Font(name=FONT, size=10)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = BORDER
            if header in INPUT_HEADERS:
                cell.fill = INPUT_FILL
            if header == "원문 PDF" and row.get("_local"):
                cell.hyperlink = row["_local"]
                cell.font = Font(name=FONT, size=10, color="0563C1", underline="single")
            if header == "원문 열기(서버·해당 쪽)" and row.get("_server"):
                cell.hyperlink = row["_server"]
                cell.font = Font(name=FONT, size=10, color="0563C1", underline="single")

    last = max(ws.max_row, 2)
    result_col = get_column_letter(headers.index("검수 결과") + 1)
    dv = DataValidation(type="list", formula1='"' + ",".join(RESULTS) + '"', allow_blank=False,
                        showErrorMessage=True, errorTitle="검수 결과", error="미검수 / 정확 / 수정 필요 / 추가 확인 중에서 골라 주세요.")
    ws.add_data_validation(dv)
    dv.add(f"{result_col}2:{result_col}{last}")
    if "올바른 판정(수정 필요 시)" in headers:
        col = get_column_letter(headers.index("올바른 판정(수정 필요 시)") + 1)
        dv2 = DataValidation(type="list", formula1='"지원 가능,확인 필요,미충족"', allow_blank=True)
        ws.add_data_validation(dv2)
        dv2.add(f"{col}2:{col}{last}")
    colors = {"정확": "C6EFCE", "수정 필요": "FFC7CE", "추가 확인": "FFEB9C"}
    for value, color in colors.items():
        ws.conditional_formatting.add(f"{result_col}2:{result_col}{last}", FormulaRule(
            formula=[f'${result_col}2="{value}"'], fill=PatternFill("solid", fgColor=color)))
    ws.freeze_panes = "D2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{last}"
    ws.column_dimensions[get_column_letter(len(headers))].hidden = True
    return result_col


def write_guide(wb, counts: dict[str, int], result_cols: dict[str, str], split: dict | None = None) -> None:
    ws = wb.create_sheet(SHEET_GUIDE, 0)
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 16
    ws.column_dimensions["C"].width = 14
    ws.column_dimensions["D"].width = 14
    ws.column_dimensions["E"].width = 14
    ws.column_dimensions["F"].width = 14
    title = Font(name=FONT, bold=True, size=14)
    bold = Font(name=FONT, bold=True)
    normal = Font(name=FONT)
    if split:
        lines = [
            (f"SSA 판정 검수표 · 담당 {split['label']}", title),
            (f"맡은 공고 {len(split['ids'])}건: {', '.join(split['ids'])}", bold),
            ("노란 칸만 채우고, 다 끝나면 파일 이름을 바꾸지 말고 그대로 돌려주세요. 원문 PDF는 같은 폴더의 originals 안에 있어요.", normal),
            ("", normal),
            ("검수 진행 현황 (수식, 파일을 열면 자동 계산)", bold),
        ]
    else:
        lines = [
            ("SSA 판정·추출 검수표", title),
            ("원본 데이터(공고 파일·연결표·학생 데이터)는 이 파일에서 바뀌지 않아요. 노란 칸만 채우고, 반영은 아래 명령으로 따로 해요.", normal),
            ("", normal),
            ("검수 진행 현황 (수식, 파일을 열면 자동 계산)", bold),
        ]
    for text, font in lines:
        ws.append([text])
        ws.cell(row=ws.max_row, column=1).font = font
    ws.append(["시트", "대상", "미검수", "정확", "수정 필요", "추가 확인"])
    for cell in ws[ws.max_row]:
        cell.font = Font(name=FONT, bold=True, color="FFFFFF")
        cell.fill = HEADER_FILL
        cell.border = BORDER
    for name, result_col in result_cols.items():
        ref = f"'{name}'!{result_col}:{result_col}"
        ws.append([name, f"=COUNTA('{name}'!A:A)-1", *[f'=COUNTIF({ref},"{v}")' for v in RESULTS]])
        for cell in ws[ws.max_row]:
            cell.font = normal
            cell.border = BORDER
    ws.append([])
    guide = [
        ("채우는 칸 (노란색)", bold),
        ("검수 결과: 미검수 / 정확 / 수정 필요 / 추가 확인 중에서 골라요 (목록에서 선택).", normal),
        ("올바른 판정(수정 필요 시): ②·③ 시트에서 '수정 필요'일 때 맞는 판정(지원 가능 / 확인 필요 / 미충족)을 골라요.", normal),
        ("수정 의견: 틀린 이유, 원문 해석, 추가로 확인할 내용을 적어요. 규칙 문제면 '연결표 수정' 등으로 적어 주세요.", normal),
        ("검수자 · 검수일: 이름과 날짜(예: 2026-11-25)를 적어요.", normal),
        ("", normal),
        ("시트 안내", bold),
        (f"① 판정 규칙 ({counts['rules']}건): 조건 연결표 + 택일 묶음. 판정 전체에 영향을 주므로 먼저 검수해요.", normal),
        (f"② 자동 판정 조건 충족 (최종 확인 필요) ({counts['eligible']}건): 학생 프로필로 판정한 조건은 모두 충족했지만 프로필로 알 수 없는 조건이 남아 최종 판정은 '확인 필요'인 사례(공고마다 2건, 지원 가능이 있으면 전수). 최종 지원 가능이 아니에요. 프로필로 판정한 조건이 맞는지, 남은 확인할 정보가 정말 프로필로 알 수 없는지 봐요.", normal),
        (f"③ 판정 표본 ({counts['sample']}건): 미충족·확인 필요를 판정 유형별로 고른 표본 + 다른 시트에 없던 공고 1건씩(공고 보강). 유형별로 1건씩 먼저 보면 빨라요.", normal),
    ]
    if split:
        guide += [
            ("원문 PDF: '원문 PDF' 칸을 누르면 같은 폴더의 originals 안 파일이 열려요. 근거 쪽수는 '원문 조건'의 (p.쪽수)를 보세요.", normal),
            ("검수 순서: ① 판정 규칙 → ② 자동 판정 조건 충족 → ③ 판정 표본. 공고 하나의 PDF를 열어 두고 그 공고의 행을 시트마다 차례로 보면 빨라요.", normal),
            ("", normal),
        ]
    else:
        guide += [
            (f"④ 추출 차이 ({counts['extract']}건): LLM 초안과 승인본 조건이 다른 공고. '승인본 조건(공고 파일)'은 승인된 공고 JSON 그대로, '실제 판정 조건(연결표 반영)'은 판정에 실제로 쓰는 규칙이에요. 둘 다 원문과 맞는지 확인해요.", normal),
            ("원문 PDF: 저장소의 data/raw/originals 파일을 열어요(이 파일이 eval/review 안에 있을 때). '원문 열기(서버·해당 쪽)'는 백엔드 서버가 켜져 있을 때 해당 쪽으로 열려요.", normal),
            ("", normal),
            ("검수 결과 반영 (원본 데이터에 반영할 때만)", bold),
            ("python eval/review_workbook.py merge <돌려받은 파일들>  → 담당별 파일을 이 검수표로 합치기", normal),
            ("python eval/review_workbook.py apply          → 무엇이 바뀌는지 미리 보기", normal),
            ("python eval/review_workbook.py apply --write  → 실제 반영", normal),
            ("정확 → reviewed=true / 수정 필요 → ②③은 올바른 판정을 적으면 reviewed=true·reviewed_status=올바른 판정, ①④는 reviewed=false / 추가 확인·미검수 → reviewed=false", normal),
            ("수정 의견 → review_note ('[검수 결과] 의견' 형태). ②③은 eval/gold/judge_review.csv, ①은 data/condition_links.json, ④는 eval/gold/extraction_review.csv", normal),
            ("", normal),
        ]
    guide += [
        ("작성 예시 (② 자동 판정 조건 충족 시트의 한 행)", bold),
    ]
    for text, font in guide:
        ws.append([text])
        ws.cell(row=ws.max_row, column=1).font = font
    ws.append(["공고 ID", "학생 ID", "시스템 판정 결과", "검수 결과", "올바른 판정", "수정 의견"])
    for cell in ws[ws.max_row]:
        cell.font = Font(name=FONT, bold=True)
        cell.border = BORDER
    ws.append(["IN-2026-004", "VS-0001", "확인 필요", "정확", "", "프로필 조건(학부·4학기 이하·3구간 이하·재학)이 모두 맞고, 남은 '2026-2학기 휴학·제적' 항목은 프로필로 알 수 없음 (예시)"])
    for cell in ws[ws.max_row]:
        cell.font = Font(name=FONT, italic=True, color="7F7F7F")
        cell.border = BORDER


def build(saved: dict | None = None, out: Path = WORKBOOK, split: dict | None = None) -> None:
    saved = saved_reviews() if saved is None else saved
    rules, sample = rule_rows(), judge_rows("표본")
    eligible = judge_rows("전수") + judge_rows("자동충족")
    extract = [] if split else extraction_rows()
    if split:
        ids = set(split["ids"])
        rules, sample, eligible = ([r for r in rows if r["공고 ID"] in ids] for rows in (rules, sample, eligible))
        for row in rules + sample + eligible:
            if row.get("_local"):
                row["_local"] = f"originals/{row['_local'].split('/')[-1]}"
    wb = Workbook()
    wb.remove(wb.active)

    review_columns = [("검수 결과", 11), ("수정 의견", 34), ("검수자", 9), ("검수일", 11)]
    pdf_columns = [("원문 PDF", 22)] if split else [("원문 PDF", 22), ("원문 열기(서버·해당 쪽)", 12)]
    result_cols = {}
    result_cols[SHEET_RULES] = write_sheet(wb, SHEET_RULES, [
        ("No", 5), ("구분", 14), ("공고 ID", 13), ("공고명", 28), ("조건 순서", 8), ("원문 조건", 45),
        ("승인본 조건(공고 파일)", 34), ("시스템 판정 규칙", 34), ("해석 필요 값(확인 필요로 판정)", 20), ("판단 근거", 50),
        *pdf_columns, *review_columns,
    ], rules, saved, lambda r: {"검수 결과": "정확"} if r.get("_saved_reviewed") else {})

    judge_columns = [
        ("No", 5), ("공고 ID", 13), ("공고명", 26), ("학생 ID", 9), ("학생 정보", 46), ("원문 조건", 52),
        ("시스템 판정 결과", 10), ("판단 근거", 70), *pdf_columns,
        ("검수 결과", 11), ("올바른 판정(수정 필요 시)", 12), ("수정 의견", 34), ("검수자", 9), ("검수일", 11),
        ("판정 방식", 30), ("원문 파일", 30),
    ]
    result_cols[SHEET_ELIGIBLE] = write_sheet(wb, SHEET_ELIGIBLE, judge_columns, eligible, saved,
                                              lambda r: csv_review_to_inputs(r["_csv"]))
    sample_columns = judge_columns[:7] + [("판정 유형", 18)] + judge_columns[7:] + [("전체 판정 근거", 70)]
    result_cols[SHEET_SAMPLE] = write_sheet(wb, SHEET_SAMPLE, sample_columns, sample, saved,
                                            lambda r: csv_review_to_inputs(r["_csv"]))
    if not split:
        result_cols[SHEET_EXTRACT] = write_sheet(wb, SHEET_EXTRACT, [
            ("No", 5), ("공고 ID", 13), ("공고명", 28), ("원문 조건", 50), ("초안 조건(LLM 추출)", 40),
            ("승인본 조건(공고 파일)", 40), ("실제 판정 조건(연결표 반영)", 40), ("판단 근거", 50), *pdf_columns, *review_columns,
        ], extract, saved, lambda r: {})

    write_guide(wb, {"rules": len(rules), "eligible": len(eligible), "sample": len(sample), "extract": len(extract)}, result_cols, split)
    wb.calculation.fullCalcOnLoad = True
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    print(f"written {out.relative_to(ROOT)}: 판정 규칙 {len(rules)} · 자동 판정 조건 충족 {len(eligible)} · 판정 표본 {len(sample)}"
          + ("" if split else f" · 추출 차이 {len(extract)}"))


ASSIGNMENTS = ROOT / "eval" / "review_assignments.json"
SPLIT_DIR = WORKBOOK.parent / "split"
PDF_DIR = ROOT / "data" / "raw" / "originals"


def split_workbooks() -> None:
    groups = json.loads(ASSIGNMENTS.read_text(encoding="utf-8"))
    every = [sid for ids in groups.values() for sid in ids]
    duplicated = sorted({sid for sid in every if every.count(sid) > 1})
    if duplicated:
        raise SystemExit(f"두 사람 이상에게 배정된 공고가 있어요: {duplicated}")
    saved = saved_reviews()
    for label, ids in groups.items():
        folder_path = SPLIT_DIR / f"review_{label}"
        if folder_path.exists():
            shutil.rmtree(folder_path)
        (folder_path / "originals").mkdir(parents=True)
        for sid in ids:
            for pdf in sorted(PDF_DIR.glob(f"{sid}_*")):
                shutil.copy2(pdf, folder_path / "originals" / pdf.name)
        build(saved, folder_path / f"review_{label}.xlsx", {"label": label, "ids": ids})
        archive = shutil.make_archive(str(folder_path), "zip", root_dir=SPLIT_DIR, base_dir=folder_path.name)
        print(f"  → {Path(archive).relative_to(ROOT)} (원문 {len(list((folder_path / 'originals').iterdir()))}개)")
    missing = sorted({r["공고 ID"] for r in rule_rows() + judge_rows("표본") + judge_rows("자동충족")} - set(every))
    if missing:
        print(f"[주의] 아무에게도 배정되지 않은 공고가 있어요: {missing}")


def merge_workbooks(paths: list[Path]) -> None:
    merged = saved_reviews()
    origin: dict[str, Path] = {}
    conflicts = []
    filled = 0
    for path in paths:
        for key, inputs in saved_reviews(path).items():
            values = {k: v for k, v in inputs.items() if v not in (None, "") and not (k == "검수 결과" and v == "미검수")}
            if not values:
                continue
            if key in origin and origin[key] != path:
                before = {k: v for k, v in merged.get(key, {}).items() if k in values}
                if before != values:
                    conflicts.append(f"{key}: {origin[key].name} {before} ↔ {path.name} {values}")
                    continue
            merged.setdefault(key, {}).update(values)
            origin[key] = path
            filled += 1
    if conflicts:
        print("같은 행을 서로 다르게 채운 곳이 있어 합치지 않았어요. 확인 후 다시 실행해 주세요.")
        print("\n".join(conflicts))
        raise SystemExit(1)
    build(merged)
    print(f"파일 {len(paths)}개에서 검수 {filled}행을 합쳤어요. 다음: python eval/review_workbook.py apply")


def read_sheet(wb, name: str) -> list[dict]:
    ws = wb[name]
    headers = [c.value for c in ws[1]]
    return [dict(zip(headers, values)) for values in ws.iter_rows(min_row=2, values_only=True) if values and values[-1]]


def _note(row: dict) -> str:
    result, note = row.get("검수 결과") or "미검수", (row.get("수정 의견") or "").strip()
    if not note and result in ("정확", "미검수"):
        return ""
    return f"[{result}] {note}".strip()


def apply(write: bool) -> None:
    wb = load_workbook(WORKBOOK)
    changes: list[str] = []

    with eval_judge.REVIEW_SHEET.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        fieldnames, csv_rows = reader.fieldnames, list(reader)
    by_key = {f"{r['student_id']}|{r['scholarship_id']}": r for r in csv_rows}
    for name in (SHEET_ELIGIBLE, SHEET_SAMPLE):
        for row in read_sheet(wb, name):
            target = by_key.get(row["키"])
            if target is None:
                changes.append(f"[건너뜀] {name} {row['키']}: judge_review.csv에 없는 행")
                continue
            result = row.get("검수 결과") or "미검수"
            reviewed, status = "false", ""
            if result == "정확":
                reviewed, status = "true", target["auto_status"]
            elif result == "수정 필요" and row.get("올바른 판정(수정 필요 시)") in STATUS_EN:
                reviewed, status = "true", STATUS_EN[row["올바른 판정(수정 필요 시)"]]
            elif result == "수정 필요":
                changes.append(f"[주의] {name} {row['키']}: 수정 필요인데 올바른 판정이 비어 있어 reviewed=false로 둬요")
            new = {"reviewed": reviewed, "reviewed_status": status, "review_note": _note(row),
                   "검수자": row.get("검수자") or "", "검수일": str(row.get("검수일") or "")}
            if any((target.get(k) or "") != v for k, v in new.items()):
                changes.append(f"judge_review.csv {row['키']}: {result}" + (f" → {status}" if status else ""))
                target.update(new)

    payload = json.loads(LINKS_PATH.read_text(encoding="utf-8"))
    links = {f"link|{l['scholarship_id']}|{l['condition_index']}": l for l in payload.get("links", [])}
    groups = {f"group|{g['scholarship_id']}|{','.join(map(str, g['condition_indexes']))}": g for g in payload.get("groups", [])}
    for row in read_sheet(wb, SHEET_RULES):
        target = links.get(row["키"]) or groups.get(row["키"])
        if target is None:
            changes.append(f"[건너뜀] {SHEET_RULES} {row['키']}: 연결표에 없는 항목")
            continue
        reviewed, note = (row.get("검수 결과") == "정확"), _note(row)
        if target.get("reviewed") != reviewed or (target.get("review_note") or "") != note:
            changes.append(f"condition_links.json {row['키']}: reviewed={str(reviewed).lower()}" + (f", 의견: {note}" if note else ""))
            target["reviewed"] = reviewed
            if note:
                target["review_note"] = note
            else:
                target.pop("review_note", None)

    extract_rows = [{"scholarship_id": r["공고 ID"], "reviewed": "true" if r.get("검수 결과") == "정확" else "false",
                     "review_result": r.get("검수 결과") or "미검수", "review_note": (r.get("수정 의견") or "").strip(),
                     "검수자": r.get("검수자") or "", "검수일": str(r.get("검수일") or "")}
                    for r in read_sheet(wb, SHEET_EXTRACT)]
    reviewed_extract = [r for r in extract_rows if r["review_result"] != "미검수" or r["review_note"]]
    if reviewed_extract:
        changes.append(f"extraction_review.csv: {len(reviewed_extract)}건 검수 내용 기록")

    if not changes:
        print("반영할 검수 내용이 없어요.")
        return
    print("\n".join(changes))
    if not write:
        print("\n미리 보기예요. 실제로 반영하려면 --write를 붙여 다시 실행하세요.")
        return
    with eval_judge.REVIEW_SHEET.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(csv_rows)
    LINKS_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with EXTRACTION_REVIEW.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(extract_rows[0]) if extract_rows else ["scholarship_id"])
        writer.writeheader()
        writer.writerows(extract_rows)
    print("\n반영했어요. python eval/eval_judge.py 로 검수 진행률과 정확도를 확인하세요.")


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("build")
    sub.add_parser("split")
    p_merge = sub.add_parser("merge")
    p_merge.add_argument("files", nargs="+", type=Path)
    p_apply = sub.add_parser("apply")
    p_apply.add_argument("--write", action="store_true")
    args = parser.parse_args()
    if args.command == "build":
        build()
    elif args.command == "split":
        split_workbooks()
    elif args.command == "merge":
        merge_workbooks(args.files)
    else:
        apply(args.write)


if __name__ == "__main__":
    main()
