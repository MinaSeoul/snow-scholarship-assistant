"""관리자 수정본: 화면이 고치는 값(EditableFields) ↔ 공고(Scholarship)

- 관리자 화면은 글자(문자열)로 값을 고친다. 서버는 그 글자를 공고 모델이 받는 값으로 바꿔서 검증한 뒤 적용한다.
- 조건의 기준값은 원래 값의 모양(숫자·참거짓·목록·글자)에 맞춰 바꾼다. 글자가 원래와 같으면 원래 값을 그대로 둔다.
- 조건 개수·종류·원문 근거(evidence)는 바꾸지 않는다. 기준값만 고친다.
- 기타 확인 사항(extra_notes)·제출·문의 연락처는 승인하면 학생 화면과 AI 맥락 블록에 함께 반영된다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from app.models import Category, ExtraNote, PostAward, Scholarship, Source
from app.services.documents import issuer_id_for, load_issuers

KST = timezone(timedelta(hours=9))


Method = Literal["online", "email", "visit", "foundation_site"]
RecommendationNeed = Literal["", "yes", "no"]

METHOD_LABELS = {"online": "온라인 접수", "email": "이메일 제출", "visit": "방문 제출", "foundation_site": "재단 홈페이지"}


class DocumentEntry(BaseModel):
    name: str = Field(max_length=200)
    required: bool = True


class EditableFields(BaseModel):
    """관리자가 고칠 수 있는 값. 날짜는 한국 시간 "YYYY-MM-DDTHH:mm", 발표일은 "YYYY-MM-DD"."""

    name: str
    organization: str
    amount: str = ""
    quota: str = ""
    recruit_start: str = ""
    deadline_school: str = ""
    deadline_foundation: str = ""
    announce_at: str = ""
    rolling: bool | None = Field(default=None, description="연중 수시 모집. 비우면 기본 공고 값을 그대로 씀")
    submit_url: str = ""
    contact_email: str = Field(default="", description="제출·문의 이메일")
    contact_phone: str = ""
    notice_text: str = Field(default="", max_length=20000, description="직접 등록한 공고의 본문")
    extra_notes: list[ExtraNote] = Field(default_factory=list, max_length=20, description="기타 확인 사항")
    post_award: list[PostAward] | None = Field(default=None, max_length=20, description="받은 뒤 지킬 것. 비우면 기본 공고 값을 그대로 씀")
    documents: list[DocumentEntry] | None = Field(default=None, max_length=30, description="제출 서류. 비우면 기본 공고 값을 그대로 씀")
    source: Source | None = Field(default=None, description="교내·교외. 비우면 기본 공고 값을 그대로 씀")
    category: Category | None = Field(default=None, description="장학 유형. 비우면 기본 공고 값을 그대로 씀")
    source_url: str | None = Field(default=None, max_length=500, description="공고 원문 링크. 비우면(null) 기본 공고 값을 그대로 씀")
    method: Method | Literal[""] | None = Field(default=None, description="제출 방법. 빈 글자면 지움, null이면 기본 공고 값을 그대로 씀")
    recommendation: RecommendationNeed | None = Field(default=None, description="추천서 필요 여부(yes·no, 빈 글자면 모름). null이면 기본 공고 값을 그대로 씀")
    recommendation_from: str | None = Field(default=None, max_length=100, description="추천인. null이면 기본 공고 값을 그대로 씀")
    conditions: list[str] = Field(default_factory=list, description="조건 순서대로 기준값 (목록은 ', '로 이어 씀)")


class ChangeItem(BaseModel):
    key: str
    label: str
    before: str
    after: str


class EditError(ValueError):
    """수정 값이 올바르지 않다. 메시지는 관리자에게 그대로 보여 준다."""


SCALAR_LABELS = {
    "name": "공고명",
    "organization": "기관",
    "amount": "지원 금액",
    "quota": "선발 규모",
    "recruit_start": "모집 시작",
    "deadline_school": "교내 마감",
    "deadline_foundation": "재단 마감",
    "announce_at": "발표일",
    "submit_url": "제출처 링크",
    "contact_email": "제출·문의 이메일",
    "contact_phone": "문의 전화",
    "notice_text": "공고 본문",
}

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def check_email(text: str) -> str:
    email = text.strip()
    if email and not _EMAIL.match(email):
        raise EditError("이메일 형식이 올바르지 않아요 (예: scholarship@sookmyung.ac.kr)")
    return email


def clean_notes(notes: list[ExtraNote]) -> list[ExtraNote]:
    return [ExtraNote(kind=n.kind, text=n.text.strip()) for n in notes if n.text.strip()]


def notes_text(notes: list[ExtraNote]) -> str:
    return "\n".join(f"[{n.kind}] {n.text}" for n in clean_notes(notes))


POST_AWARD_LABELS = {
    "duplicate": "중복 수혜",
    "grade": "성적 유지",
    "leave": "휴학·학적",
    "report": "제출",
    "activity": "행사·활동",
}


def clean_post_award(items: list[PostAward]) -> list[PostAward]:
    return [
        item.model_copy(update={
            "title": item.title.strip(),
            "detail": (item.detail or "").strip() or None,
            "evidence": (item.evidence or "").strip() or None,
        })
        for item in items if item.title.strip()
    ]


def post_award_text(items: list[PostAward]) -> str:
    return "\n".join(
        " / ".join(filter(None, [f"[{POST_AWARD_LABELS[item.kind]}] {item.title}", item.detail, item.evidence]))
        for item in clean_post_award(items)
    )


def documents_text(items: list[DocumentEntry]) -> str:
    names = {required: ", ".join(d.name.strip() for d in items if d.required is required and d.name.strip()) for required in (True, False)}
    return "\n".join(f"{label}: {names[required]}" for required, label in ((True, "필수"), (False, "선택")) if names[required])


def recommendation_need(s: Scholarship) -> RecommendationNeed:
    required = s.application.recommendation.required if s.application.recommendation else None
    return "" if required is None else "yes" if required else "no"


def recommendation_dict(need: RecommendationNeed, who: str) -> dict | None:
    if not need:
        return None
    return {"required": need == "yes", "from": (who.strip() or None) if need == "yes" else None}


def _recommendation_from(s: Scholarship) -> str:
    return (s.application.recommendation.from_ if s.application.recommendation else None) or ""


def _documents(base: Scholarship) -> list[DocumentEntry]:
    return [DocumentEntry(name=d.name, required=d.required) for d in base.documents]


# ---------- 공고 → 글자 ----------

def _local(value: datetime | None) -> str:
    return value.astimezone(KST).strftime("%Y-%m-%d" if value.second else "%Y-%m-%dT%H:%M") if value else ""


def value_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "예" if value else "아니요"
    if isinstance(value, list):
        return ", ".join(str(v) for v in value)
    return str(value)


def fields_from_scholarship(s: Scholarship) -> EditableFields:
    return EditableFields(
        name=s.name,
        organization=s.organization,
        amount=s.amount or "",
        quota=s.quota or "",
        recruit_start=_local(s.recruit_start),
        deadline_school=_local(s.deadlines.school),
        deadline_foundation=_local(s.deadlines.foundation),
        announce_at=s.announce_at.isoformat() if s.announce_at else "",
        rolling=s.rolling,
        submit_url=s.application.submit_url or "",
        contact_email=s.contact_email or "",
        contact_phone=s.contact_phone or "",
        notice_text=s.notice_text or "",
        extra_notes=list(s.extra_notes),
        post_award=s.post_award,
        documents=_documents(s),
        source=s.source,
        category=s.category,
        source_url=s.source_url or "",
        method=s.application.method or "",
        recommendation=recommendation_need(s),
        recommendation_from=_recommendation_from(s),
        conditions=[value_text(c.value) for c in s.conditions],
    )


# ---------- 글자 → 공고 ----------

def _datetime(text: str, label: str) -> datetime | None:
    text = text.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        text += "T00:00:01" if label == SCALAR_LABELS["recruit_start"] else "T23:59:59"
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise EditError(f"{label}: 날짜·시간 형식이 올바르지 않아요 (예: 2026-12-11T17:00)") from exc
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=KST)


def _date(text: str, label: str) -> date | None:
    text = text.strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text)
    except ValueError as exc:
        raise EditError(f"{label}: 날짜 형식이 올바르지 않아요 (예: 2026-12-18)") from exc


def _condition_value(text: str, original: Any, label: str) -> Any:
    """글자를 원래 값의 모양에 맞춰 바꾼다. 글자가 원래와 같으면 원래 값을 그대로 쓴다."""
    text = text.strip()
    if text == value_text(original):
        return original
    if original is None:
        return text or None
    if isinstance(original, bool):
        if text in ("예", "true", "True"):
            return True
        if text in ("아니요", "false", "False"):
            return False
        raise EditError(f"{label}: '예' 또는 '아니요'로 적어 주세요")
    if isinstance(original, int):
        try:
            return int(text)
        except ValueError as exc:
            raise EditError(f"{label}: 정수로 적어 주세요 (예: 2)") from exc
    if isinstance(original, float):
        try:
            return float(text)
        except ValueError as exc:
            raise EditError(f"{label}: 숫자로 적어 주세요 (예: 3.5)") from exc
    if isinstance(original, list):
        parts = [p.strip() for p in text.split(",") if p.strip()]
        if original and all(isinstance(v, int) for v in original):
            try:
                return [int(p) for p in parts]
            except ValueError as exc:
                raise EditError(f"{label}: 정수를 쉼표로 이어 적어 주세요 (예: 2, 3)") from exc
        return parts
    return text


def apply_fields(base: Scholarship, fields: EditableFields) -> Scholarship:
    """기본 공고에 수정값을 적용한 새 공고. 올바르지 않으면 EditError."""
    if len(fields.conditions) != len(base.conditions):
        raise EditError(f"조건은 {len(base.conditions)}개여야 해요 (지금 {len(fields.conditions)}개). 조건을 더하거나 빼는 것은 지원하지 않아요")
    name = fields.name.strip()
    organization = fields.organization.strip()
    if not name:
        raise EditError("공고명을 비울 수 없어요")
    if not organization and base.organization:
        raise EditError("기관을 비울 수 없어요")
    submit_url = fields.submit_url.strip()
    if submit_url and submit_url != (base.application.submit_url or "") and not submit_url.lower().startswith(("http://", "https://")):
        raise EditError("제출처 링크는 http:// 또는 https://로 시작해야 해요")

    source_url = (fields.source_url if fields.source_url is not None else base.source_url or "").strip()
    if source_url != (base.source_url or "") and source_url and not source_url.lower().startswith(("http://", "https://")):
        raise EditError("공고 원문 링크는 http:// 또는 https://로 시작해야 해요")

    data = base.model_dump(mode="python", by_alias=True)
    data["name"] = name
    data["source_url"] = source_url or None
    if fields.source is not None:
        data["source"] = fields.source
    if fields.category is not None:
        data["category"] = fields.category
    if fields.method is not None:
        data["application"]["method"] = fields.method or None
    need = recommendation_need(base) if fields.recommendation is None else fields.recommendation
    who = _recommendation_from(base) if fields.recommendation_from is None else fields.recommendation_from
    if (need, who.strip()) != (recommendation_need(base), _recommendation_from(base)):
        data["application"]["recommendation"] = recommendation_dict(need, who)
    data["organization"] = organization
    data["amount"] = fields.amount.strip() or None
    data["quota"] = fields.quota.strip() or None
    data["recruit_start"] = _datetime(fields.recruit_start, SCALAR_LABELS["recruit_start"])
    data["deadlines"] = {
        "school": _datetime(fields.deadline_school, SCALAR_LABELS["deadline_school"]),
        "foundation": _datetime(fields.deadline_foundation, SCALAR_LABELS["deadline_foundation"]),
    }
    data["announce_at"] = _date(fields.announce_at, SCALAR_LABELS["announce_at"])
    if fields.rolling is not None:
        data["rolling"] = fields.rolling
    data["application"]["submit_url"] = submit_url or None
    data["contact_email"] = fields.contact_email.strip() or None
    data["contact_phone"] = fields.contact_phone.strip() or None
    data["notice_text"] = fields.notice_text.strip() or None
    data["extra_notes"] = [n.model_dump() for n in clean_notes(fields.extra_notes)]
    if fields.documents is not None:
        known = {d.name: d.issuer_id for d in base.documents}
        issuers = None
        documents = []
        for d in fields.documents:
            name = d.name.strip()
            if not name:
                continue
            if name not in known and issuers is None:
                issuers = load_issuers().items
            issuer = known[name] if name in known else issuer_id_for(name, issuers)
            documents.append({"name": name, "required": d.required, "issuer_id": issuer})
        data["documents"] = documents
    if fields.post_award is not None:
        data["post_award"] = [item.model_dump() for item in clean_post_award(fields.post_award)]
    for index, (text, condition) in enumerate(zip(fields.conditions, base.conditions)):
        label = f"조건 {index + 1}"
        data["conditions"][index]["value"] = _condition_value(text, condition.value, label)
    try:
        return Scholarship.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        raise EditError(f"공고 형식에 맞지 않아요 ({where}: {first['msg']})") from exc


# ---------- 변경 비교 ----------

def diff_fields(before: EditableFields, after: EditableFields, base: Scholarship) -> list[ChangeItem]:
    changes: list[ChangeItem] = []
    for key, label in SCALAR_LABELS.items():
        old, new = getattr(before, key), getattr(after, key)
        if old.strip() != new.strip():
            changes.append(ChangeItem(key=key, label=label, before=old, after=new))
    old_rolling = base.rolling if before.rolling is None else before.rolling
    new_rolling = base.rolling if after.rolling is None else after.rolling
    if old_rolling != new_rolling:
        changes.append(ChangeItem(key="rolling", label="연중 수시 모집", before=value_text(old_rolling), after=value_text(new_rolling)))
    old_notes, new_notes = notes_text(before.extra_notes), notes_text(after.extra_notes)
    if old_notes != new_notes:
        changes.append(ChangeItem(key="extra_notes", label="기타 확인 사항", before=old_notes, after=new_notes))
    old_post = post_award_text((base.post_award if before.post_award is None else before.post_award) or [])
    new_post = post_award_text((base.post_award if after.post_award is None else after.post_award) or [])
    if old_post != new_post:
        changes.append(ChangeItem(key="post_award", label="받은 뒤 지킬 것", before=old_post, after=new_post))
    for key, label, show in (
        ("source", "구분", lambda v: {"internal": "교내", "external": "교외"}.get(v, v)),
        ("category", "유형", str),
        ("source_url", "공고 원문 링크", str),
        ("method", "제출 방법", lambda v: METHOD_LABELS.get(v, "")),
        ("recommendation", "추천서", lambda v: {"yes": "필요", "no": "필요 없음"}.get(v, "")),
        ("recommendation_from", "추천인", str),
    ):
        default = getattr(fields_from_scholarship(base), key)
        old = getattr(before, key)
        new = getattr(after, key)
        old_text, new_text = show(default if old is None else old).strip(), show(default if new is None else new).strip()
        if old_text != new_text:
            changes.append(ChangeItem(key=key, label=label, before=old_text, after=new_text))
    old_docs = documents_text(_documents(base) if before.documents is None else before.documents)
    new_docs = documents_text(_documents(base) if after.documents is None else after.documents)
    if old_docs != new_docs:
        changes.append(ChangeItem(key="documents", label="제출 서류", before=old_docs, after=new_docs))
    for index in range(max(len(before.conditions), len(after.conditions))):
        old = before.conditions[index] if index < len(before.conditions) else ""
        new = after.conditions[index] if index < len(after.conditions) else ""
        if old.strip() != new.strip():
            field = base.conditions[index].field if index < len(base.conditions) else "조건"
            changes.append(ChangeItem(key=f"conditions.{index}", label=field, before=old, after=new))
    return changes
