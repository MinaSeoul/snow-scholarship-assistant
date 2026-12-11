"""Markdown 내보내기: 장학금 후보와 준비 서류를 노션 등에 붙여넣기 좋은 Markdown으로

- 저장된 데이터(공고·발급처)와 코드 판정 결과로만 만든다. AI 호출 없음.
- 후보 = 지원 가능·확인 전이고 마감 전인 공고 (지원 불가·마감은 기본으로 뺌). 순서는 /list와 같다.
- 첫 번째 표는 개발 방향 문서의 모양을 따른다: 마감 | 장학금 | 판정 | 준비 서류 | 원문
- 판정 문구는 확인 전 공고를 "지원 가능"으로 단정하지 않는다. 확인 전이면 남은 직접 확인 항목을 그대로 적는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.judge_models import DocumentItem, DocumentsResponse, ListItem
from app.models import Scholarship
from app.services.dates import now_kst
from app.services.documents import IssuerLoad, build_documents
from app.services.listing import build_list

STATUS_TEXT = {"eligible": "지원 가능(확인된 조건 기준)", "needs_check": "확인 전", "ineligible": "지원 불가"}


@dataclass
class ExportResult:
    markdown: str
    count: int
    scholarship_ids: list[str]


def _cell(text: str | None) -> str:
    """표 칸 안에서 깨지지 않게: 줄바꿈은 공백으로, |는 이스케이프."""
    return " ".join((text or "").split()).replace("|", "\\|")


def _date(value: str | None) -> str | None:
    return value[:10] if value else None


def _deadline_cell(item: ListItem) -> str:
    if item.rolling:
        return "연중 수시"
    open_ = [d for d in (item.dday_school, item.dday_foundation) if d and not d.closed]
    if not open_:
        return "마감" if item.closed else "마감일 미정"
    first = min(open_, key=lambda d: d.days_left)
    return f"{first.label} ({_date(first.deadline)})"


def _status_cell(item: ListItem) -> str:
    text = STATUS_TEXT[item.status]
    if item.status != "needs_check":
        return text
    notes = []
    if item.summary.auto_cleared:
        notes.append("자동 판정 조건 모두 충족")
    if item.missing_fields:
        notes.append("정보 부족: " + ", ".join(item.missing_fields))
    manual = len(item.check_items)
    if manual:
        notes.append(f"직접 확인 {manual}개")
    return text + (f" ({' · '.join(notes)})" if notes else "")


_SHORT_MAX = 24


def _short(name: str) -> str:
    """서류 이름이 길면 괄호 설명을 떼고 줄인다 (표 칸이 한 줄에 읽히게)."""
    text = " ".join(re.split(r"[(（]", name, maxsplit=1)[0].split()) or " ".join(name.split())
    return text if len(text) <= _SHORT_MAX else text[: _SHORT_MAX - 1] + "…"


def _docs_cell(documents: DocumentsResponse | None) -> str:
    if documents is None or not documents.documents:
        return "공고 원문 확인"
    required = [d for d in documents.documents if d.required] or documents.documents
    rest = len(documents.documents) - 1
    return _short(required[0].name) + (f" 외 {rest}" if rest > 0 else "")


_URL = re.compile(r"https?://[^\s,|<>\"]+")


def _first_url(text: str | None) -> str | None:
    """공고 링크가 여러 개(쉼표·| 구분)이면 첫 번째만. Markdown 링크가 깨지지 않게 괄호·공백을 인코딩한다."""
    match = _URL.search(text or "")
    if not match:
        return None
    return match.group(0).rstrip(";").replace("(", "%28").replace(")", "%29").replace(" ", "%20")


def _link(scholarship: Scholarship) -> str:
    url = _first_url(scholarship.source_url)
    return f"[링크]({url})" if url else "-"


def _document_line(doc: DocumentItem) -> str:
    parts = ["필수" if doc.required else "선택"]
    if doc.kind == "self":
        parts.append("직접 준비")
    elif doc.issuer:
        parts.append(f"{doc.issuer.where} 발급")
        if doc.issuer.how:
            parts.append(_cell(doc.issuer.how))
        if doc.issuer.lead_days > 0:
            parts.append(f"발급에 영업일 {doc.issuer.lead_days}일")
    if doc.start_by and doc.issuer and doc.issuer.lead_days > 0:
        parts.append(f"늦어도 {doc.start_by[5:]}까지 발급 시작" + (" (이미 늦음)" if doc.late else ""))
    line = f"  - [ ] {_cell(doc.name)} — {', '.join(parts)}"
    issuer_url = _first_url(doc.issuer.url) if doc.issuer else None
    if issuer_url:
        line += f" · [발급처]({issuer_url})"
    return line


def build_export(
    student: Any,
    student_id: str,
    scholarships: list[Scholarship],
    issuers: IssuerLoad,
    *,
    now: datetime | None = None,
    scholarship_ids: list[str] | None = None,
    include_closed: bool = False,
    include_ineligible: bool = False,
) -> ExportResult:
    now = now or now_kst()
    by_id = {s.id: s for s in scholarships}
    listing = build_list(student, student_id, scholarships, now=now)

    if scholarship_ids:
        wanted = set(scholarship_ids)
        items = [i for i in listing.items if i.scholarship_id in wanted]
    else:
        items = [
            i for i in listing.items
            if (include_ineligible or i.status != "ineligible") and (include_closed or not i.closed)
        ]

    name = getattr(student, "display_name", None)
    lines = [
        "# 내 맞춤 장학금 후보",
        "",
        f"기준일 {now.date().isoformat()} · 학생 {student_id}" + (f" ({name})" if name else ""),
        "",
        "> 판정은 공고 원문 조건과 학생 프로필로 코드가 계산한 결과예요. "
        "\"확인 전\"은 공고 원문에서 직접 확인해야 할 조건이 남았다는 뜻이에요.",
        "",
    ]
    if not items:
        lines.append("표시할 장학금이 없어요.")
        return ExportResult("\n".join(lines) + "\n", 0, [])

    documents: dict[str, DocumentsResponse] = {
        i.scholarship_id: build_documents(by_id[i.scholarship_id], issuers, now=now) for i in items
    }

    lines += ["| 마감 | 장학금 | 판정 | 준비 서류 | 원문 |", "| --- | --- | --- | --- | --- |"]
    for item in items:
        lines.append(
            "| " + " | ".join([
                _cell(_deadline_cell(item)),
                _cell(item.name),
                _cell(_status_cell(item)),
                _cell(_docs_cell(documents[item.scholarship_id])),
                _link(by_id[item.scholarship_id]),
            ]) + " |"
        )

    lines += ["", "## 공고별 준비 서류", ""]
    for number, item in enumerate(items, start=1):
        docs = documents[item.scholarship_id]
        lines.append(f"### {number}. {item.name}")
        lines.append(f"- 판정: {_status_cell(item)}")
        deadlines = []
        if item.dday_school:
            deadlines.append(f"교내 {_date(item.dday_school.deadline)} ({item.dday_school.label})")
        if item.dday_foundation:
            deadlines.append(f"재단 {_date(item.dday_foundation.deadline)} ({item.dday_foundation.label})")
        lines.append("- 마감: " + (" · ".join(deadlines) if deadlines else ("연중 수시 모집" if item.rolling else "공고 원문 확인")))
        if item.check_items:
            lines.append("- 직접 확인할 것:")
            lines += [f"  - [ ] {_cell(text)}" for text in item.check_items]
        if docs.documents:
            lines.append("- 준비 서류:")
            lines += [_document_line(d) for d in docs.documents]
        else:
            lines.append("- 준비 서류: 아직 정리되지 않았어요. 공고 원문을 확인해 주세요.")
        lines.append("")

    return ExportResult("\n".join(lines).rstrip() + "\n", len(items), [i.scholarship_id for i in items])
