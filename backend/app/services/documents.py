"""제출 서류 체크리스트: 서류별 발급처와 준비 시작일(영업일 역산)

- 공고의 documents(이름·필수 여부·issuer_id)에 발급처 DB(data/issuers.json)를 붙인다.
- 준비 시작일 = 남은 마감 중 가장 빠른 마감일에서 발급 소요 영업일(lead_days)만큼 거슬러 올라간 날.
- 발급처가 없는 서류(학생이 직접 쓰는 서류)와 발급처 DB에 없는 issuer_id는 날짜를 계산하지 않는다.
- 발급처 DB 파일이 없거나 비어 있어도 서류 이름과 필수 여부는 보여 준다.

담당: ① 백엔드·판정
"""
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from pydantic import ValidationError

from app.judge_models import DocumentItem, DocumentsResponse, IssuerInfo
from app.models import Issuer, Scholarship
from app.services.dates import business_days_before, dday_pair, deadline_text, now_kst

log = logging.getLogger("ssa.documents")

def issuer_id_for(name: str, issuers: dict[str, Issuer]) -> str | None:
    plain = re.sub(r"\s", "", name)
    for issuer in issuers.values():
        if re.sub(r"\s|\(.*?\)", "", issuer.document) in plain:
            return issuer.id
    return None


ISSUERS_PATH = Path(__file__).resolve().parents[3] / "data" / "issuers.json"


@dataclass
class IssuerLoad:
    items: dict[str, Issuer] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def load_issuers(path: Path | None = None) -> IssuerLoad:
    """발급처를 읽는다. 경로를 주지 않고 DB가 켜져 있으면 DB에서, 아니면 파일에서 읽는다."""
    if path is None:
        from app.db.session import db_enabled, get_engine

        if db_enabled():
            try:
                from app.db.repository import read_issuers

                return IssuerLoad(items=read_issuers(get_engine()))
            except Exception:
                log.exception("DB에서 발급처를 읽지 못해 파일에서 읽어요")
    return load_issuers_from_files(path)


def load_issuers_from_files(path: Path | None = None) -> IssuerLoad:
    """발급처 DB를 읽는다. 파일이 없거나 비어 있으면 빈 결과, 항목이 틀리면 그 항목만 건너뛰고 경고."""
    path = path or ISSUERS_PATH
    result = IssuerLoad()
    if not path.is_file():
        return result
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        result.warnings.append(f"{path.name}: 파일을 읽지 못했어요 ({type(exc).__name__})")
        log.warning("발급처 DB 건너뜀: %s", result.warnings[-1])
        return result
    if not isinstance(rows, list):
        result.warnings.append(f"{path.name}: 발급처 목록(배열)이 아니어서 건너뛰었어요")
        log.warning("발급처 DB 건너뜀: %s", result.warnings[-1])
        return result
    for index, row in enumerate(rows):
        try:
            issuer = Issuer.model_validate(row)
        except ValidationError as exc:
            first = exc.errors()[0]
            where = ".".join(str(part) for part in first["loc"])
            result.warnings.append(f"{path.name}[{index}]: 발급처 형식과 달라 건너뛰었어요 ({where}: {first['msg']})")
            continue
        if issuer.id in result.items:
            result.warnings.append(f"{path.name}[{index}]: 발급처 id({issuer.id})가 중복돼 뒤의 항목을 건너뛰었어요")
            continue
        result.items[issuer.id] = issuer
    for warning in result.warnings:
        log.warning("발급처 DB 건너뜀: %s", warning)
    return result


def _iso(value: datetime | None) -> str | None:
    return deadline_text(value)


def build_documents(
    scholarship: Scholarship,
    issuers: IssuerLoad,
    *,
    now: datetime | None = None,
) -> DocumentsResponse:
    now = now or now_kst()
    today = now.date()
    pair = dday_pair(_iso(scholarship.deadlines.school), _iso(scholarship.deadlines.foundation), now)
    given = [(name, d) for name, d in (("school", pair.school), ("foundation", pair.foundation)) if d]
    open_ = sorted(((n, d) for n, d in given if not d.closed), key=lambda nd: nd[1].deadline_date)
    closed = bool(given) and not open_
    basis_name, basis = open_[0] if open_ else (None, None)

    items: list[DocumentItem] = []
    for doc in scholarship.documents:
        issuer = issuers.items.get(doc.issuer_id) if doc.issuer_id else None
        if doc.issuer_id is None:
            kind = "self"
        elif issuer is None:
            kind = "unknown_issuer"
        else:
            kind = "issuer"

        start_by = days_until = None
        late = False
        if issuer is not None and basis is not None:
            start = business_days_before(basis.deadline_date, issuer.lead_days)
            start_by = start.isoformat()
            days_until = (start - today).days
            late = days_until < 0
        items.append(
            DocumentItem(
                name=doc.name,
                required=doc.required,
                kind=kind,
                issuer=IssuerInfo(id=issuer.id, where=issuer.where, how=issuer.how, url=issuer.url, lead_days=issuer.lead_days)
                if issuer
                else None,
                start_by=start_by,
                days_until_start=days_until,
                late=late,
            )
        )
    return DocumentsResponse(
        scholarship_id=scholarship.id,
        basis=basis_name,
        basis_deadline=basis.deadline if basis else None,
        closed=closed,
        documents=items,
        warnings=issuers.warnings,
    )
