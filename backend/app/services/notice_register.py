from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import Category, ConditionField, ConditionType, ExtraNote, Op, PostAward, Scholarship, Source
from app.services import notice_extract, notice_files
from app.services.admin import ADMIN_NAME, _engine, _now
from app.services.admin_auth import admin_id
from app.services.admin_edits import DocumentEntry as NewDocument, EditError, FormEntry, PrepInfo, apply_prep, build_forms, check_group_id, RecommendationNeed, recommendation_dict, _condition_value, _date, _datetime, check_email, clean_notes, clean_post_award
from app.services.dates import now_kst
from app.services.documents import issuer_id_for, load_issuers

FIRST_NUMBER = 901
DEFAULT_CONDITION = "공고 원문에서 자격 요건을 직접 확인"


class NewCondition(BaseModel):
    type: ConditionType = "required"
    text: str = Field(max_length=500, description="기준값 (목록은 ', '로 이어 씀)")
    field: ConditionField = "other"
    op: Op = "manual"
    value: Any = None
    unit: str | None = Field(default=None, max_length=30)
    exception: str | None = Field(default=None, max_length=300)
    judgeable: bool = False
    evidence: str = Field(default="", max_length=1000)
    page: int | None = Field(default=None, ge=1)
    file: str | None = Field(default=None, max_length=200)


class NewNotice(BaseModel):
    source: Source
    category: Category
    name: str = Field(max_length=200)
    organization: str = Field(max_length=100)
    amount: str = ""
    quota: str = ""
    recruit_start: str = ""
    deadline_school: str = ""
    deadline_foundation: str = ""
    announce_at: str = ""
    rolling: bool = False
    method: Literal["online", "email", "visit", "foundation_site"] | None = None
    submit_url: str = ""
    source_url: str = ""
    recommendation: RecommendationNeed = ""
    recommendation_from: str = Field(default="", max_length=100)
    contact_email: str = Field(default="", max_length=200)
    contact_phone: str = Field(default="", max_length=50)
    notice_text: str = Field(default="", max_length=20000)
    conditions: list[NewCondition] = Field(default_factory=list, max_length=30)
    documents: list[NewDocument] = Field(default_factory=list, max_length=30)
    forms: list[FormEntry] = Field(default_factory=list, max_length=20)
    prep: PrepInfo = Field(default_factory=PrepInfo)
    group_id: str = Field(default="", max_length=80, description="같은 장학 묶음 ID. 비우면 새 공고 ID")
    posted_at: str = Field(default="", max_length=10, description="공고 게시일. 비우면 오늘")
    extra_notes: list[ExtraNote] = Field(default_factory=list, max_length=20)
    post_award: list[PostAward] | None = Field(default=None, max_length=20)
    publish: bool = Field(default=True, description="true면 바로 학생에게 공개, false면 미검수로 저장")


def _url(text: str, label: str) -> str | None:
    url = text.strip()
    if url and not url.lower().startswith(("http://", "https://")):
        raise EditError(f"{label}는 http:// 또는 https://로 시작해야 해요")
    return url or None


def _condition(c: NewCondition, file_names: set[str]) -> dict:
    text = c.text.strip()
    original = float(c.value) if c.field.startswith("gpa") and type(c.value) is int else c.value
    value = text if c.op == "manual" or c.field == "other" else _condition_value(text, original, "자격 조건")
    op = "manual" if c.field == "other" else c.op
    file = c.file if c.file in file_names else None
    return notice_extract.build_condition(
        c.type, text, c.field, op, value, c.unit, c.exception, c.judgeable, c.evidence.strip(), c.page, file)


def _post_award(items: list[PostAward] | None, file_names: set[str]) -> list[dict] | None:
    if items is None:
        return None
    return [
        item.model_dump() if item.file in file_names else {**item.model_dump(), "file": None, "page": None}
        for item in clean_post_award(items)
    ]


def build_scholarship(notice: NewNotice, scholarship_id: str, file_names: set[str] = frozenset()) -> Scholarship:
    name, organization = notice.name.strip(), notice.organization.strip()
    if not name:
        raise EditError("공고명을 적어 주세요")
    start = _datetime(notice.recruit_start, "모집 시작")
    school = _datetime(notice.deadline_school, "교내 마감")
    foundation = _datetime(notice.deadline_foundation, "재단 마감")
    if start and any(d and d < start for d in (school, foundation)):
        raise EditError("마감이 모집 시작보다 빨라요. 날짜를 확인해 주세요")

    issuers = load_issuers().items
    conditions = [c for c in notice.conditions if c.text.strip()] or [NewCondition(text=DEFAULT_CONDITION)]
    documents = [(d.name.strip(), d.required) for d in notice.documents if d.name.strip()]
    data = {
        "id": scholarship_id,
        "source": notice.source,
        "name": name,
        "group_id": check_group_id(notice.group_id) if notice.group_id.strip() else scholarship_id,
        "organization": organization,
        "category": notice.category,
        "quota": notice.quota.strip() or None,
        "amount": notice.amount.strip() or None,
        "recruit_start": start,
        "deadlines": {"school": school, "foundation": foundation},
        "announce_at": _date(notice.announce_at, "발표일"),
        "rolling": notice.rolling,
        "conditions": [_condition(c, file_names) for c in conditions],
        "documents": [
            {"name": doc, "required": required, "issuer_id": issuer_id_for(doc, issuers)} for doc, required in documents
        ],
        "application": {
            "method": notice.method, "submit_url": _url(notice.submit_url, "제출처 링크"),
            "recommendation": recommendation_dict(notice.recommendation, notice.recommendation_from),
            "forms": build_forms([f for f in notice.forms if not f.file or f.file in file_names]),
        },
        "contact_email": check_email(notice.contact_email) or None,
        "contact_phone": notice.contact_phone.strip() or None,
        "extra_notes": [n.model_dump() for n in clean_notes(notice.extra_notes)],
        "post_award": _post_award(notice.post_award, file_names),
        "notice_text": notice.notice_text.strip() or None,
        "source_url": _url(notice.source_url, "공고 원문 링크"),
        "posted_at": _date(notice.posted_at, "공고 게시일") or now_kst().date(),
        "collected_at": now_kst().date(),
        "review": {"status": "approved", "reviewer": ADMIN_NAME, "reviewed_at": now_kst().date()}
        if notice.publish else {"status": "draft"},
    }
    apply_prep(data, notice.prep)
    try:
        return Scholarship.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        raise EditError(f"공고 형식에 맞지 않아요 ({'.'.join(map(str, first['loc']))}: {first['msg']})") from exc


def _next_id(existing: set[str], source: str) -> str:
    prefix = f"{'IN' if source == 'internal' else 'EX'}-{now_kst().year}-"
    used = [int(i[len(prefix):]) for i in existing if i.startswith(prefix) and i[len(prefix):].isdigit()]
    return f"{prefix}{max([FIRST_NUMBER - 1, *used]) + 1}"


def register(notice: NewNotice, files: list[tuple[str, bytes]]) -> Scholarship:
    engine = _engine()
    if not notice.notice_text.strip() and not files:
        raise EditError("공고 본문을 적거나 첨부 파일을 올려 주세요")
    checked = notice_files.validate(files, set())
    for _ in range(5):
        scholarship = build_scholarship(notice, _next_id(repository.read_all_scholarship_ids(engine), notice.source), {n for n, _ in checked})
        change = {"at": _now(), "by": admin_id(), "action": "register"}
        if repository.insert_manual_scholarship(engine, scholarship, "approved" if notice.publish else "pending", change, checked):
            return scholarship
    raise EditError("공고 번호를 만들지 못했어요. 다시 시도해 주세요")


def is_manual(scholarship_id: str) -> bool:
    return db_enabled() and scholarship_id in repository.read_manual_ids(get_engine())
