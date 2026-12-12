<<<<<<< Updated upstream
"""챗봇에 보낼 메시지 만들기 (조항 + 판정 결과, 공고 기준 + 분량)

상담 챗봇 입력 = 맥락 블록 + 학생 질문. 형식은 docs/api.md 「챗봇 입력 형식」과 같아요.
- 맥락 블록은 서버가 /judge 결과(JudgeResult)로 매번 새로 만든다. 프론트가 보낸 판정은 쓰지 않는다.
- 판정을 바꾸지 말 것, 근거를 인용할 것 같은 규칙은 Studio 에이전트 프롬프트(studio/counsel/)에 둔다.
  여기서는 데이터만 넣어서 호출마다 같은 규칙 문장을 반복해 보내지 않는다.
- 학생 프로필 전체는 넣지 않는다. 판정에 쓰인 값만 reasons[].actual로 들어간다.

런타임에는 표준 라이브러리와 판정 라벨(judge.FIELD_LABELS)·포털 칸 목록만 쓴다(모델은 타입 표기에만 사용).

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import re
from datetime import date
from typing import TYPE_CHECKING, Any, Iterable, Literal, Mapping, Protocol

from app.services.experience_file import normalize_experience_text
from app.services.judge import FIELD_LABELS, NO_CONDITIONS_NOTE
from app.services.portal_import import NOT_PROVIDED_BY_PORTAL

if TYPE_CHECKING:
    from app.models import ConditionReason, JudgeResult

Role = Literal["user", "assistant"]

# 한 번 호출에 보내는 이전 대화 수 (질문·답변 각각 1개로 셈). 크레딧과 토큰을 줄이려고 제한한다.
MAX_HISTORY_MESSAGES = 6

RESULT_LABELS = {"met": "충족", "unmet": "미충족", "missing": "정보 부족", "manual": "직접 확인"}
TYPE_LABELS = {"required": "필수", "exclude": "제외", "preferred": "우대"}
# 확인할 조건을 보여 줄 순서: 미충족 → 정보 부족 → 직접 확인 (met는 따로 한 줄로)
_RESULT_ORDER = {"unmet": 0, "missing": 1, "manual": 2}


class DdayLike(Protocol):
    deadline: str
    label: str


class Turn(Protocol):
    role: Role
    content: str


def _value(v: Any) -> str:
    if v is None:
        return "값 없음"
    if isinstance(v, bool):
        return "예" if v else "아니요"
    if isinstance(v, float):
        return f"{v:g}"
    if isinstance(v, (list, tuple)):
        return "/".join(_value(x) for x in v)
    return str(v)


def _criterion(reason: ConditionReason) -> str:
    """기준값을 operator에 맞춰 읽기 쉽게: gte 3.5 → '3.5 이상'."""
    req = _value(reason.required)
    op = reason.operator
    if op == "gte":
        return f"{req} 이상"
    if op == "lte":
        return f"{req} 이하"
    if op == "in":
        return f"{req} 중 하나"
    if op == "not_in":
        return f"{req} 제외"
    return req  # eq, None(manual 등)


# 원문 파일 종류 → 학생에게 보일 이름. 파일명 규칙은 pipeline/README.md (<ID>_<종류>[_번호].<확장자>)
_FILE_KINDS = {
    "notice": "공고문",
    "guide": "안내문",
    "essay_form": "자기소개서 양식",
    "application_form": "신청서 양식",
    "recommendation_form": "추천서 양식",
}
_MISSING = object()


def source_label(file: Any = _MISSING) -> str:
    """근거가 있는 원문 파일 이름을 학생이 알아볼 이름으로: 'EX-2026-014_guide.pdf' → '안내문'.

    - file 값이 아예 없으면(판정 결과가 아직 file을 넘기지 않음) 어느 파일인지 모르므로 '원문'
    - file이 None이면 공고 원문(notice)이라는 뜻이라 '공고문' (models.py Condition.file 설명과 같음)
    - 같은 종류가 여러 개면 번호를 붙임: '..._notice_2.pdf' → '공고문 2'
    """
    if file is _MISSING:
        return "원문"
    if not file:
        return "공고문"
    stem = str(file).rsplit("/", 1)[-1].rsplit(".", 1)[0]  # EX-2026-009_notice_1
    kind = stem.split("_", 1)[1] if "_" in stem else stem  # notice_1
    num = None
    head, _, tail = kind.rpartition("_")
    if head and tail.isdigit():
        kind, num = head, tail
    label = _FILE_KINDS.get(kind, "첨부 문서")
    return f"{label} {num}" if num else label


def _evidence(reason: ConditionReason) -> str | None:
    """근거 "원문 문구" (공고문 1쪽). 같은 종류 파일이 여러 개면 (공고문 2, 3쪽)."""
    ev = reason.evidence
    if ev is None:
        return None
    label = source_label(getattr(ev, "file", _MISSING))
    if ev.page is None:
        where = label
    elif label[-1].isdigit():
        where = f"{label}, {ev.page}쪽"
    else:
        where = f"{label} {ev.page}쪽"
    return f'근거 "{ev.quote}" ({where})'


def _check_line(reason: ConditionReason) -> str:
    parts = [
        reason.label,
        TYPE_LABELS.get(reason.type, reason.type),
        RESULT_LABELS.get(reason.result, reason.result),
        f"기준 {_criterion(reason)}",
        f"학생 {_value(reason.actual)}",
    ]
    ev = _evidence(reason)
    if ev:
        parts.append(ev)
    # 학생 값이 있는데 직접 확인이면 코드가 단정하지 않은 이유(예외 조항·비교 불가·프로필로 알 수 없음)가 message에 있다.
    # 이게 없으면 챗봇이 "3.3이라 기준에 못 미쳐요"처럼 미충족으로 말해 버린다.
    if ((reason.result == "manual" and reason.actual is not None) or reason.checked_by_student) and reason.message:
        parts.append(f"설명 {' '.join(reason.message.split())}")
    guide = _guide(reason)
    if guide:
        parts.append(guide)
    return "- " + " | ".join(parts)


# 줄마다 학생을 어디로 안내할지 서버가 정해 둔다. 챗봇이 칸 종류를 보고 고르면 틀리기 쉬워서(12/11 스모크에서 포털 안내 누락).
_PORTAL_GUIDE = "안내 프로필의 「포털 정보 가져오기」"
_PROFILE_GUIDE = "안내 프로필의 「SSA에서 직접 입력하는 정보」"
_BUTTONS = {
    "required": "버튼 「충족해요」·「충족하지 않아요」",
    "exclude": "버튼 「해당하지 않아요」·「해당해요」",
}


def _guide(reason: ConditionReason) -> str | None:
    """정보 부족 → 입력할 곳, 직접 확인 → 자격 조건의 확인 버튼 이름. 그 밖에는 없음."""
    if reason.waived or reason.type == "preferred":
        return None
    if reason.result == "missing":
        return _PROFILE_GUIDE if reason.field in PROFILE_FIELDS else _PORTAL_GUIDE
    if reason.result == "manual" and reason.check_key:
        return _BUTTONS.get(reason.type)
    return None


def _met_item(reason: ConditionReason) -> str:
    if reason.checked_by_student:  # 학생이 원문을 보고 직접 확인함 (PUT /judge/checks)
        return f"{reason.label}(학생 확인)"
    return f"{reason.label}({_value(reason.actual)})"


def _deadline(title: str, d: DdayLike | None) -> str | None:
    if d is None:
        return None
    return f"{title} {d.label} ({d.deadline.replace('T', ' ')})"


# 메일 주소·전화번호는 챗봇에 값을 넘기지 않고 화면 위치 안내로 바꾼다.
# SNOWCHAT 가드레일이 메시지 전체(맥락 포함)를 마스킹해서, 값을 넘겨도 챗봇에는 "email"처럼 가려진 글자만 간다 (12/12 확인).
# 학생 화면에는 원래 값이 그대로 보인다.
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# 0으로 시작하는 국내 번호(구분자 있음 또는 숫자 9~11자리), 1588·1644·1899 같은 대표번호. 연도·금액은 건드리지 않음
_PHONE = re.compile(r"(?<![\d-])(?:0\d{1,2}[-.)\s]\d{3,4}[-.\s]\d{4}|0\d{8,10}|1[568]\d{2}-\d{4})(?![\d-])")
NOTE_EMAIL = "(메일 주소는 화면 「기타 확인 사항」에서 확인)"
NOTE_PHONE = "(전화번호는 화면 「기타 확인 사항」에서 확인)"


def hide_contacts(text: str, email: str = NOTE_EMAIL, phone: str = NOTE_PHONE) -> str:
    """글 속 메일 주소·전화번호를 화면 위치 안내로 바꾼다."""
    return _PHONE.sub(phone, _EMAIL.sub(email, text))


def extra_note_lines(scholarship: Any) -> list[str]:
    notes = getattr(scholarship, "extra_notes", None) or []
    return [f"- [{n.kind}] {hide_contacts(' '.join(n.text.split()))}" for n in notes if n.text.strip()]


def extra_notes_block(scholarship: Any) -> str:
    lines = extra_note_lines(scholarship)
    return "[기타 확인 사항]" + ("\n" + "\n".join(lines) if lines else " 없음")


def with_extra_notes(context: str, scholarship: Any) -> str:
    return f"{context}\n{extra_notes_block(scholarship)}" if extra_note_lines(scholarship) else context


MAX_NOTICE_CHARS = 3000


def notice_context(scholarship: Any) -> str:
    lines: list[str] = []
    # 값 대신 "있음"과 화면 위치만 (위 hide_contacts 설명). 챗봇은 그 화면을 안내한다
    contact = [label for label, value in (
        ("제출·문의 메일", getattr(scholarship, "contact_email", None)), ("문의 전화", getattr(scholarship, "contact_phone", None)),
    ) if value]
    if contact:
        lines.append("[제출·문의처] " + "·".join(contact) + " 있음 → 안내 화면 「장학금 요약」의 「제출·문의」에서 확인")
    if extra_note_lines(scholarship):
        lines.append(extra_notes_block(scholarship))
    body = (getattr(scholarship, "notice_text", None) or "").strip()
    if body:
        lines.append("[공고 본문]\n" + (body if len(body) <= MAX_NOTICE_CHARS else body[:MAX_NOTICE_CHARS] + "… (이하 생략)"))
    return "\n".join(lines)


def build_context(
    judge: JudgeResult,
    school: DdayLike | None = None,
    foundation: DdayLike | None = None,
    scholarship: Any = None,
) -> str:
    """JudgeResult(+D-day)를 맥락 블록 문자열로 바꾼다. 같은 입력이면 항상 같은 출력."""
    name = judge.scholarship_name or judge.scholarship_id
    head = [f"{name} ({judge.scholarship_id})"]
    head += [x for x in (_deadline("교내 마감", school), _deadline("재단 마감", foundation)) if x]
    s = judge.summary
    lines = [
        "[장학금] " + " · ".join(head),
        (
            f"[판정] {judge.label} ({judge.status}) — 충족 {s.met} · 미충족 {s.unmet} · "
            f"정보 부족 {s.missing} · 직접 확인 {s.manual}"
            + (f" · 판정 제외 {s.waived}" if s.waived else "")
            + f" (전체 {s.total})"
        ),
    ]

    reasons = list(judge.reasons)
    counted = [r for r in reasons if not r.waived]
    checks = sorted((r for r in counted if r.result != "met"), key=lambda r: _RESULT_ORDER.get(r.result, 9))
    met = [r for r in counted if r.result == "met"]

    lines.append("[확인할 조건]" + ("" if checks else " 없음"))
    lines += [_check_line(r) for r in checks]
    lines.append("[충족한 조건] " + (", ".join(_met_item(r) for r in met) if met else "없음"))
    waived = [r for r in reasons if r.waived]
    if waived:
        lines.append("[판정 제외(택일)] " + ", ".join(f"{r.label}({RESULT_LABELS.get(r.result, r.result)})" for r in waived))

    # 빠진 정보 중 학생이 프로필에 직접 넣는 칸만 (포털 칸은 묻지 않음. 정보 부족 조건은 [확인할 조건]에 그대로 있음)
    profile = list(dict.fromkeys(PROFILE_FIELDS[f] for f in judge.missing_fields if f in PROFILE_FIELDS))
    lines.append("[프로필에서 입력할 정보] " + (", ".join(profile) if profile else "없음"))
    extra = notice_context(scholarship) if scholarship is not None else ""
    if extra:
        lines.append(extra)
    return "\n".join(lines)


def trim_history(
    history: Iterable[Turn], limit: int = MAX_HISTORY_MESSAGES, max_chars: int | None = None,
) -> list[dict[str, str]]:
    """최근 limit개만 남기고, max_chars가 있으면 글자 수 합계가 그 안에 들 때까지 오래된 것부터 버린다.
    맨 앞이 assistant면 user가 나올 때까지 버린다."""
    turns = [{"role": t.role, "content": t.content} for t in history][-limit:] if limit > 0 else []
    if max_chars is not None:
        while turns and sum(len(t["content"]) for t in turns) > max_chars:
            turns.pop(0)
    while turns and turns[0]["role"] != "user":
        turns.pop(0)
    return turns


def build_counsel_messages(
    context: str,
    question: str,
    history: Iterable[Turn] = (),
    limit: int = MAX_HISTORY_MESSAGES,
    max_chars: int | None = None,
) -> list[dict[str, str]]:
    """Studio API에 보낼 messages. 서버가 대화를 저장하지 않으므로 이전 대화를 함께 보낸다.

    맥락 블록은 보내는 목록의 첫 user 메시지 앞에 한 번만 붙인다.
    """
    messages = trim_history(history, limit, max_chars) + [{"role": "user", "content": question}]
    first = messages[0]
    first["content"] = f"{context}\n\n[학생 질문] {first['content']}"
    return messages


# ---------------------------------------------------------------------------
# 목록 상담 (맞춤 목록·캘린더에서 "내 장학금 AI에게 묻기")
# 맥락 블록은 /list 추천순 결과(ListItem)로 만든다. 형식은 studio/counsel/overview_agent.md 「받는 정보」와 같아요.
# 메시지 조립은 공고 상담과 같은 build_counsel_messages를 쓴다.
# ---------------------------------------------------------------------------

OVERVIEW_STATUS_ORDER = ("eligible", "needs_check", "ineligible")
_MISSING_SUFFIX = " 정보 없음"
_MAX_AMOUNT_CHARS = 30
_MAX_CHECK_CHARS = 45
OVERVIEW_MAX_CHECKS = 3  # 공고 한 줄에 보여 줄 확인할 것 수. 나머지는 "외 n개"


class _SummaryLike(Protocol):
    auto_cleared: bool
    unmet: int


class _DdayInfoLike(Protocol):
    deadline: str
    label: str
    closed: bool


class OverviewItem(Protocol):
    scholarship_id: str
    name: str
    status: str
    label: str
    summary: _SummaryLike
    rolling: bool
    closed: bool
    amount: str | None
    dday_school: _DdayInfoLike | None
    dday_foundation: _DdayInfoLike | None
    check_items: list[str]
    missing_fields: list[str]


# 학생이 내 장학 프로필 「SSA에서 직접 입력하는 정보」에 넣는 칸. 포털 값(평점·학적 등)은 챗봇이 묻지 않는다
PROFILE_FIELDS: dict[str, str] = {f: FIELD_LABELS.get(f, f) for f in NOT_PROVIDED_BY_PORTAL}


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "…"


def overview_label(item: OverviewItem) -> str:
    if item.status == "needs_check" and item.summary.auto_cleared:
        return f"{item.label} · 내 조건 충족"
    return item.label


def _open_deadline(item: OverviewItem) -> tuple[str, str] | None:
    """남은 마감 중 가장 빠른 것: (마감 시각 문자열, "재단 D-3 (2026-12-13)"). 없으면 None."""
    open_ = [(d.deadline, f"{title} {d.label} ({d.deadline[:10]})")
             for title, d in (("교내", item.dday_school), ("재단", item.dday_foundation)) if d and not d.closed]
    return min(open_) if open_ else None


def _overview_deadline(item: OverviewItem) -> str:
    nearest = _open_deadline(item)
    if nearest:
        return nearest[1]
    return "상시" if item.rolling else "-"


OVERVIEW_IMMINENT_DAYS = 7  # [마감 임박]: 기준일부터 이 날수 안에 마감되는 장학금


def overview_imminent(items: Iterable[OverviewItem], today: str, days: int = OVERVIEW_IMMINENT_DAYS) -> list[OverviewItem]:
    """기준일부터 days일 안에 마감되는 장학금, 마감 빠른 순 (같으면 목록 순서). 상시 모집은 넣지 않는다.

    모델이 날짜를 직접 비교하면 "이번 주 마감"을 잘못 고른다(12/10 스모크). 그래서 서버가 골라서 넘긴다.
    """
    base = date.fromisoformat(today)
    picked = []
    for order, item in enumerate(items):
        nearest = _open_deadline(item)
        if nearest and not item.rolling and 0 <= (date.fromisoformat(nearest[0][:10]) - base).days <= days:
            picked.append((nearest[0], order, item))
    return [item for _, _, item in sorted(picked, key=lambda x: (x[0], x[1]))]


# ---------- 준비 칸: 공고 JSON에서 자소서·추천서·학적을 코드로 정리 ----------
# 서류 이름을 모델이 읽고 판단하면 틀리기 쉬워서(예: "온라인 지원서 (… essay 3개 문항 …)") 서버가 미리 정리한다.
# "알 수 없음"은 서류 목록이 없거나 "원문 확인" 같은 말뿐일 때. "없음"으로 바꿔 말하면 안 된다(프롬프트 규칙).
_WRITING_KEYWORDS = ("자기소개서", "자소서", "계획서", "essay", "에세이", "답변서")
_RECOMMEND_KEYWORDS = ("추천",)
_VAGUE_DOCUMENT_KEYWORDS = ("원문 확인", "원문에 없음", "세부 목록", "공고문 확인")
_NO_DOCUMENT_KEYWORDS = ("별도 신청절차 없음",)


def _has(text: str, keywords: Iterable[str]) -> bool:
    low = text.casefold()
    return any(k.casefold() in low for k in keywords)


def _documents_known(scholarship: Any) -> bool:
    """서류 목록으로 "없음"을 말할 수 있는가: 목록이 있고, 원문을 보라는 말뿐인 서류가 없다."""
    names = [d.name for d in scholarship.documents]
    return bool(names) and not any(_has(n, _VAGUE_DOCUMENT_KEYWORDS) for n in names)


def _writing(scholarship: Any) -> str:
    docs = list(scholarship.documents)
    app = scholarship.application
    if any(f.required and f.feedback_upload for f in app.forms) or app.essays:
        return "필요"
    if any(d.required and _has(d.name, _WRITING_KEYWORDS) for d in docs):
        return "필요"
    if any(_has(d.name, _WRITING_KEYWORDS) for d in docs) or any(f.feedback_upload for f in app.forms):
        return "선택"
    return "없음" if _documents_known(scholarship) else "알 수 없음"


def _recommendation(scholarship: Any) -> str:
    docs = list(scholarship.documents)
    rec = scholarship.application.recommendation
    if (rec is not None and rec.required) or any(d.required and _has(d.name, _RECOMMEND_KEYWORDS) for d in docs):
        return "필수"
    if any(_has(d.name, _RECOMMEND_KEYWORDS) for d in docs):
        return "선택"
    if (rec is not None and rec.required is False) or _documents_known(scholarship):
        return "없음"
    return "알 수 없음"


def _enrollment(scholarship: Any) -> str:
    conds = [c for c in scholarship.conditions if c.field == "enrollment_status"]
    if any(c.op == "manual" for c in conds):
        return "직접 확인"
    values = lambda c: c.value if isinstance(c.value, list) else [c.value]  # noqa: E731
    if any(c.type == "exclude" and "휴학" in values(c) for c in conds):
        return "휴학생 제외"
    required = [v for c in conds if c.type == "required" for v in values(c)]
    if "휴학" in required:
        return "휴학생도 가능"
    if required:
        return "재학생만"
    if any(c.field == "other" and ("휴학" in c.evidence or "재학" in c.evidence) for c in scholarship.conditions):
        return "직접 확인"
    return "공고에 조건 없음"


def overview_prep(scholarship: Any) -> str:
    """준비 칸 한 줄: "자소서·계획서 필요 · 추천서 필수 · 학적 재학생만". 공고 JSON(Scholarship)으로만 계산한다."""
    if any(_has(d.name, _NO_DOCUMENT_KEYWORDS) for d in scholarship.documents):
        writing = recommendation = "없음"
    else:
        writing, recommendation = _writing(scholarship), _recommendation(scholarship)
    return f"자소서·계획서 {writing} · 추천서 {recommendation} · 학적 {_enrollment(scholarship)}"


def _overview_checks(item: OverviewItem) -> str:
    if item.status == "ineligible":
        return f"미충족 조건 {item.summary.unmet}개"
    if not item.check_items:
        return "-"
    # 원문 한 문장에서 조건이 여러 개 나오면 문구가 같다(예: "만 24세 이하의 둘째아 이상 자녀"). 개수는 그대로, 문구는 한 번만
    # 직접 확인에는 번호를 붙인다. 챗봇이 [확인 버튼 공고ID 번호]로 가리키면 서버가 manual_groups의 같은 번호로 찾는다
    unique = list(dict.fromkeys(item.check_items))
    shown, number = [], 0
    for c in unique:
        if c.endswith(_MISSING_SUFFIX):
            label = f"정보 없음: {c[: -len(_MISSING_SUFFIX)]}"
        elif c == NO_CONDITIONS_NOTE:
            label = f"직접 확인: {_cut(c, _MAX_CHECK_CHARS)}"
        else:
            number += 1
            label = f"직접 확인 {number}: {_cut(c, _MAX_CHECK_CHARS)}"
        if len(shown) < OVERVIEW_MAX_CHECKS:
            shown.append(label)
    rest = len(unique) - len(shown)
    return f"확인할 것 {len(item.check_items)}개: " + ", ".join(shown) + (f" 외 {rest}개" if rest else "")


_KEY_SUFFIX = re.compile(r"#\d+$")
CHECK_TAG = re.compile(r"\[\s*확인 버튼\s+([A-Z]{2}-\d{4}-\d{3})(?:\s+(\d{1,2}))?\s*\]")
MAX_SUGGESTIONS = 5  # 답 하나에 띄울 확인 버튼 묶음 수


def manual_groups(result: Any) -> list[tuple[str, str, list[str]]]:
    """판정 결과에서 학생이 확인할 수 있는 직접 확인 조건을 문구별로 묶는다: [(문구, 필수·제외, 조건 키들)].

    순서와 묶음은 목록 맥락의 "직접 확인 n"과 같다 (check_items 순서, 같은 문구는 하나로).
    한 문장에서 조건이 둘 나오면(예: "만 24세 이하의 둘째아 이상 자녀") 버튼 하나로 둘 다 확인한다.
    """
    groups: dict[str, tuple[str, list[str]]] = {}
    for r in result.reasons:
        if not r.check_key or r.result != "manual" or r.waived or r.type == "preferred":
            continue
        text = _KEY_SUFFIX.sub("", r.check_key)
        kind, keys = groups.setdefault(text, (r.type, []))
        keys.append(r.check_key)
    return [(text, kind, keys) for text, (kind, keys) in groups.items()]


def parse_check_tags(answer: str) -> tuple[str, list[tuple[str, int | None]]]:
    """답에서 [확인 버튼 공고ID 번호] 표시를 찾아 지운다. 돌려주는 값: (표시를 지운 답, [(공고 ID, 번호 또는 None)])."""
    tags = [(m.group(1), int(m.group(2)) if m.group(2) else None) for m in CHECK_TAG.finditer(answer)]
    clean = CHECK_TAG.sub("", answer)
    clean = re.sub(r"[ \t]+\n", "\n", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean, list(dict.fromkeys(tags))


def overview_profile_fields(items: Iterable[OverviewItem]) -> list[tuple[str, int]]:
    """확인 필요 공고에서 빠진 프로필 직접 입력 칸(PROFILE_FIELDS)과 그 공고 수. 많은 순, 같으면 목록에서 먼저 나온 것.

    포털이 주는 칸(평점 등)이 비어 있어도 넣지 않는다. 학생이 채팅으로 알려 줄 값이 아니라서.
    """
    counts: dict[str, int] = {}
    for item in items:
        if item.status != "needs_check":
            continue
        for field in dict.fromkeys(f for f in item.missing_fields if f in PROFILE_FIELDS):
            label = PROFILE_FIELDS[field]
            counts[label] = counts.get(label, 0) + 1
    return sorted(counts.items(), key=lambda kv: -kv[1])  # sorted는 안정 정렬이라 동점이면 먼저 나온 것


def build_overview_context(
    items: Iterable[OverviewItem],
    *,
    today: str,
    scope: Literal["맞춤 목록", "캘린더"] = "맞춤 목록",
    prep: Mapping[str, str] | None = None,
    notes: Mapping[str, list[str]] | None = None,
) -> str:
    """추천순 ListItem 목록을 목록 상담 맥락 블록으로 바꾼다. 마감이 모두 지난 공고는 뺀다.

    prep: 공고 ID → 준비 칸(overview_prep). 없는 공고는 "-"
    notes: 공고 ID → 기타 확인 사항 줄(extra_note_lines, 메일·전화는 이미 화면 위치 안내로 바뀐 것). 목록 순서대로 적는다
    """
    open_items = [i for i in items if not i.closed]
    labels: dict[str, str] = {}
    counts: dict[str, int] = {}
    for item in open_items:
        labels.setdefault(item.status, item.label)
        counts[item.status] = counts.get(item.status, 0) + 1
    summary = " · ".join(f"{labels[s]} {counts[s]}" for s in OVERVIEW_STATUS_ORDER if counts.get(s))

    lines = [f"[상담 범위] {scope}", f"[기준일] {today}", f"[내 판정 요약] {summary or '없음'}"]
    imminent = overview_imminent(open_items, today)
    lines.append(f"[마감 임박] {OVERVIEW_IMMINENT_DAYS}일 안, 마감 빠른 순" if imminent else "[마감 임박] 없음")
    lines += [f"- {i.name} | {i.scholarship_id} | {overview_label(i)} | {_overview_deadline(i)}" for i in imminent]
    prep = prep or {}
    lines.append("[장학금 목록]" + ("" if open_items else " 없음"))
    lines += [
        f"- {i.name} | {i.scholarship_id} | {overview_label(i)} | {_overview_deadline(i)} | "
        f"{_cut(i.amount, _MAX_AMOUNT_CHARS) if i.amount else '-'} | {prep.get(i.scholarship_id, '-')} | {_overview_checks(i)}"
        for i in open_items
    ]
    notes = notes or {}
    note_lines = [f"- {i.name} | {i.scholarship_id} | {line.removeprefix('- ')}"
                  for i in open_items for line in notes.get(i.scholarship_id, [])]
    lines.append("[기타 확인 사항]" + ("" if note_lines else " 없음"))
    lines += note_lines
    fields = overview_profile_fields(open_items)
    lines.append("[프로필에서 입력할 정보] " + (", ".join(f"{label} (확인 전 {n}건)" for label, n in fields) if fields else "없음"))
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# 지원서 피드백 (초안 점검·소재 찾기)
# 맥락 블록은 공고 JSON에서 만든다. 학생 프로필은 넣지 않는다.
# 형식은 studio/feedback/feedback_agent.md, coach_agent.md 「받는 정보」와 같아요.
# ---------------------------------------------------------------------------

# 한 번 호출에 보내는 이전 대화 수 (소재 찾기). 질문 7개 + 정리 + 문단 쓰기(구성 3~4단계)까지 담을 수 있게.
# 맥락 블록은 남은 대화의 첫 학생 메시지에 다시 붙으므로 잘려도 공고 정보는 잃지 않는다.
MAX_COACH_HISTORY_MESSAGES = 30
# 이전 대화 글자 수 합계 상한. 넘으면 오래된 것부터 버린다 (한 번 호출에 보내는 양이 끝없이 커지지 않게. 정상 대화는 이보다 훨씬 짧다)
MAX_COACH_HISTORY_CHARS = 16000


def _weighted_evaluation(scholarship: Any) -> list[Any]:
    """배점이 하나라도 있는 application.evaluation. 배점 없는 evaluation은 '서류 심사·면접' 같은 전형 단계인 경우가 많다."""
    app = getattr(scholarship, "application", None)
    items = list(getattr(app, "evaluation", None) or [])
    return items if any(e.weight is not None for e in items) else []


def evaluation_criteria(scholarship: Any) -> list[str]:
    """피드백 기준이 되는 평가 요소 이름.

    1. 배점이 있는 application.evaluation (예: 예술활동의 전문성 50%)
    2. 없으면 evaluation_points (공고의 내용 기준, 예: 교회에 가치 있다고 판단되는 주제 연구)
    3. 그것도 없으면 배점 없는 application.evaluation (전형 단계라도 없는 것보다 낫다)
    """
    weighted = _weighted_evaluation(scholarship)
    if weighted:
        return [e.item for e in weighted]
    points = list(getattr(scholarship, "evaluation_points", None) or [])
    if points:
        return points
    app = getattr(scholarship, "application", None)
    return [e.item for e in (getattr(app, "evaluation", None) or [])]


def _evaluation_lines(scholarship: Any) -> list[str]:
    weighted = {e.item: e.weight for e in _weighted_evaluation(scholarship)}
    return [
        f"{i}. {name}" + (f" (배점 {round(weighted[name] * 100)}%)" if weighted.get(name) is not None else "")
        for i, name in enumerate(evaluation_criteria(scholarship), 1)
    ]


# 작성 규칙 중 지원서 글쓰기에 관한 것만 (제출처·메일 제목 같은 접수 규칙은 뺀다)
_WRITING_RULE = re.compile(r"자기\s?소개서|학업\s?계획서|계획서|분량|글자|\d[\d,]*\s*자|작성|서식|글꼴|pt\b")


def _essay_line(essay: Any, number: int) -> str:
    """'- 문항 0 | 제목 | "원문" | 분량 …'. 번호는 공고 문항 순서(0부터)로, 코치·점검이 문항을 번호로 가리킬 때 쓴다."""
    title = f"{essay.title} | " if getattr(essay, "title", None) else ""
    limit = f" | 분량 {essay.limit}" if getattr(essay, "limit", None) else ""
    return f"- 문항 {number} | {title}\"{essay.prompt}\"{limit}"


def build_application_context(
    scholarship: Any,
    essay_index: int | None = None,
    school: DdayLike | None = None,
    foundation: DdayLike | None = None,
) -> str:
    """공고 1건의 지원서 기준(취지·평가 요소·문항·작성 규칙·AI 규정)을 맥락 블록으로. 같은 입력이면 항상 같은 출력.

    essay_index를 주면 그 문항만, 없으면 모든 문항을 넣는다.
    """
    app = getattr(scholarship, "application", None)
    head = [f"{scholarship.name} ({scholarship.id})"]
    head += [x for x in (_deadline("교내 마감", school), _deadline("재단 마감", foundation)) if x]
    lines = ["[장학금] " + " · ".join(head)]
    lines.append("[장학 취지] " + (scholarship.purpose or "없음"))

    evaluation = _evaluation_lines(scholarship)
    lines.append("[평가 요소]" + ("" if evaluation else " 없음"))
    lines += evaluation

    numbered = list(enumerate(getattr(app, "essays", None) or []))
    if essay_index is not None and 0 <= essay_index < len(numbered):
        numbered = [numbered[essay_index]]
    lines.append("[문항]" + ("" if numbered else " 없음 (공고 본문과 첨부 양식에서 찾지 못함)"))
    lines += [_essay_line(e, i) for i, e in numbered]

    rules = [r for r in (getattr(app, "writing_rules", None) or []) if _WRITING_RULE.search(r)]
    lines.append("[작성 규칙] " + (" / ".join(rules) if rules else "없음"))
    lines.append("[AI 활용 규정] " + (getattr(app, "ai_policy", None) or "없음"))
    return "\n".join(lines)


def build_review_messages(
    context: str,
    draft: str,
    count_line: str,
    sentences: list[str] | None = None,
    plan: str | None = None,
    essay_index: int | None = None,
    others: Iterable[tuple[int, Any, str]] = (),
) -> list[dict[str, str]]:
    """초안 점검은 한 번 호출로 끝난다. 글자 수는 서버가 센 값을 넣는다(AI가 세지 않게).

    - [문장 목록]: 초안을 서버가 나눈 문장. 번호와 글자 수(코드 계산)가 붙어 있고, 챗봇은 문장을 번호로만 가리킨다.
    - [글의 구성]: 소재 찾기에서 받은 소재 메모·글의 구성. 없으면 "없음".
    - [다른 문항 초안]: 같은 공고 다른 문항의 초안. 문항 번호(0부터)와 제목. 없으면 "없음".
    """
    from app.services.text_count import count_text  # 런타임 의존을 지원서 피드백 경로에만 둔다

    lines = [context, f"[글자 수] {count_line}"]
    if essay_index is not None:
        lines.append(f"[지금 문항 번호] {essay_index}")
    sentence_lines = [f"{i}. ({count_text(s).chars_with_spaces}자) {s}" for i, s in enumerate(sentences or [], 1)]
    lines.append("[문장 목록]" + ("\n" + "\n".join(sentence_lines) if sentence_lines else " 없음"))
    lines.append("[글의 구성]" + (f"\n{plan}" if plan else " 없음"))
    other_blocks = [f"- 문항 {i} | {getattr(e, 'title', None) or '문항'} | \"{e.prompt}\"\n{text}" for i, e, text in others]
    lines.append("[다른 문항 초안]" + ("\n" + "\n".join(other_blocks) if other_blocks else " 없음"))
    lines.append(f"\n[초안]\n{draft}")
    return [{"role": "user", "content": "\n".join(lines)}]


# 학생이 붙여 넣는 경험 목록 최대 길이 (엑셀·시트 복사, 텍스트 나열)
MAX_EXPERIENCES_CHARS = 4000


def format_experiences(text: str | None) -> str | None:
    """붙여 넣은 경험 목록을 맥락 블록용으로. 엑셀·시트 복사 표와 마크다운 표를 "칸 | 칸"으로 정리한다
    (services/experience_file.py normalize_experience_text: 구분선·바깥 |·<br> 정리, 셀 안 줄바꿈 합침, 빈 칸 '-')."""
    if not text:
        return None
    return "\n".join(normalize_experience_text(text)) or None


def build_draft_messages(
    context: str,
    masters: Iterable[tuple[str, str, str]],
    experiences: str | None,
    memo: str | None = None,
    limit: str | None = None,
    adjust: str | None = None,
    notes: str = "[기타 확인 사항] 없음",
    others: str | None = None,
    plan: str | None = None,
    current: str | None = None,
    revision: str | None = None,
) -> list[dict[str, str]]:
    """초안 작성은 한 번 호출로 끝난다 (분량 재시도는 [분량 조정]을 붙인 새 호출). 같은 입력이면 항상 같은 출력.

    - masters: (항목 id, 항목 제목, 학생 글). 학생이 쓴 항목만, 틀의 순서대로. 없으면 [마스터 자소서] 없음.
    - experiences: 화면이 합친 경험 목록 (format_experiences로 정리). 없으면 없음.
    - limit: "공백 포함 1,000자 이내"처럼 단위가 있는 분량 (코드가 정함). adjust: 지난 초안 글자 수(코드가 센 값).
    - plan: 소재 찾기 대화에서 정리한 소재 메모·글의 구성(또는 전체 소재 배분). 있으면 초안이 그 소재를 중심으로 쓴다. 없으면 [소재 계획] 없음.
    - others: 같은 지원서의 다른 문항 제목과 이미 쓴 글 (겹치지 않게 재료를 나누는 데만 쓴다). 없으면 [다른 문항] 없음.
    - current·revision: 채팅으로 고칠 때만. 편집기의 지금 글과 학생의 수정 요청. 있으면 처음부터 다시 쓰지 않고 그 글을 요청대로 고친다. 없으면 [현재 초안]·[수정 요청] 없음.
    - 챗봇 프롬프트의 「받는 정보」 블록 이름과 같아야 한다 (studio/feedback/draft_agent.md).
    """
    master_blocks = [f"## {item_id} | {title}\n{text}" for item_id, title, text in masters]
    formatted = format_experiences(experiences)
    lines = [
        context,
        notes,
        "[분량] " + (limit or "없음"),
        "[분량 조정] " + (adjust or "없음"),
        "[마스터 자소서]" + (("\n" + "\n\n".join(master_blocks)) if master_blocks else " 없음"),
        "[경험 목록]" + (("\n" + formatted) if formatted else " 없음"),
        "[학생 메모] " + ((memo or "").strip() or "없음"),
        "[소재 계획]" + ((chr(10) + plan.strip()) if (plan or "").strip() else " 없음"),
        "[다른 문항] " + ((others or "").strip() or "없음"),
        "[현재 초안]" + ((chr(10) + current.strip()) if (current or "").strip() else " 없음"),
        "[수정 요청] " + ((revision or "").strip() or "없음"),
    ]
    return [{"role": "user", "content": "\n".join(lines)}]


def build_fit_messages(
    context: str,
    masters: Iterable[tuple[str, str, str]],
    experiences: str | None,
    notes: str = "[기타 확인 사항] 없음",
) -> list[dict[str, str]]:
    """적합성 분석은 한 번 호출로 끝난다. 초안 챗봇의 [모드] 블록으로 분석 모드를 켠다 (블록이 없으면 초안 작성).

    - 블록 이름은 초안 작성과 같고(마스터 자소서·경험 목록), 분량·학생 메모는 없다. 같은 입력이면 항상 같은 출력.
    """
    master_blocks = [f"## {item_id} | {title}\n{text}" for item_id, title, text in masters]
    formatted = format_experiences(experiences)
    lines = [
        context,
        "[모드] 적합성 분석",
        notes,
        "[마스터 자소서]" + (("\n" + "\n\n".join(master_blocks)) if master_blocks else " 없음"),
        "[경험 목록]" + (("\n" + formatted) if formatted else " 없음"),
    ]
    return [{"role": "user", "content": "\n".join(lines)}]


def build_coach_messages(
    context: str,
    message: str,
    history: Iterable[Turn] = (),
    experiences: str | None = None,
    scope: str = "essay",
    essay_count: int = 0,
    carry_over: str | None = None,
    other_materials: str | None = None,
) -> list[dict[str, str]]:
    """소재 찾기 대화. 상담과 같은 방식으로 첫 학생 메시지 앞에 맥락 블록을 붙인다.

    - [범위]: 지원서 전체(문항별로 소재를 배분) 또는 문항 하나(구성·문단 쓰기).
    - [경험 목록]: 서버가 대화를 저장하지 않으므로 화면이 매번 같이 보낸다.
    - [이전 정리]: 「전체」 범위에서 이 문항에 배분된 소재. 문항 범위 코치가 이어받는다.
    - [다른 문항 소재]: 이미 다른 문항(전체 범위에서는 모든 문항)에 나눈 소재. 코치가 같은 경험을 겹쳐 고르지 않게 한다.
    """
    scope_line = f"지원서 전체 (문항 {essay_count}개)" if scope == "all" else "문항 하나"
    formatted = format_experiences(experiences)
    carried = (carry_over or "").strip()
    others = (other_materials or "").strip()
    context = (
        context
        + f"\n[범위] {scope_line}"
        + "\n[경험 목록]" + (("\n" + formatted) if formatted else " 없음")
        + "\n[이전 정리]" + (("\n" + carried) if carried else " 없음")
        + "\n[다른 문항 소재]" + (("\n" + others) if others else " 없음")
    )
    return build_counsel_messages(context, message, history, limit=MAX_COACH_HISTORY_MESSAGES, max_chars=MAX_COACH_HISTORY_CHARS)
=======
"""챗봇에 보낼 메시지 만들기 (조항 + 판정 결과, 공고 기준 + 분량)

상담 챗봇 입력 = 맥락 블록 + 학생 질문. 형식은 docs/api.md 「챗봇 입력 형식」과 같아요.
- 맥락 블록은 서버가 /judge 결과(JudgeResult)로 매번 새로 만든다. 프론트가 보낸 판정은 쓰지 않는다.
- 판정을 바꾸지 말 것, 근거를 인용할 것 같은 규칙은 Studio 에이전트 프롬프트(studio/counsel/)에 둔다.
  여기서는 데이터만 넣어서 호출마다 같은 규칙 문장을 반복해 보내지 않는다.
- 학생 프로필 전체는 넣지 않는다. 판정에 쓰인 값만 reasons[].actual로 들어간다.

런타임에는 표준 라이브러리와 판정 라벨(judge.FIELD_LABELS)·포털 칸 목록만 쓴다(모델은 타입 표기에만 사용).

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import re
from datetime import date
from typing import TYPE_CHECKING, Any, Iterable, Literal, Mapping, Protocol

from app.services.experience_file import normalize_experience_text
from app.services.judge import FIELD_LABELS, NO_CONDITIONS_NOTE
from app.services.portal_import import NOT_PROVIDED_BY_PORTAL

if TYPE_CHECKING:
    from app.models import ConditionReason, JudgeResult

Role = Literal["user", "assistant"]

# 한 번 호출에 보내는 이전 대화 수 (질문·답변 각각 1개로 셈). 크레딧과 토큰을 줄이려고 제한한다.
MAX_HISTORY_MESSAGES = 6

RESULT_LABELS = {"met": "충족", "unmet": "미충족", "missing": "정보 부족", "manual": "직접 확인"}
TYPE_LABELS = {"required": "필수", "exclude": "제외", "preferred": "우대"}
# 확인할 조건을 보여 줄 순서: 미충족 → 정보 부족 → 직접 확인 (met는 따로 한 줄로)
_RESULT_ORDER = {"unmet": 0, "missing": 1, "manual": 2}


class DdayLike(Protocol):
    deadline: str
    label: str


class Turn(Protocol):
    role: Role
    content: str


def _value(v: Any) -> str:
    if v is None:
        return "값 없음"
    if isinstance(v, bool):
        return "예" if v else "아니요"
    if isinstance(v, float):
        return f"{v:g}"
    if isinstance(v, (list, tuple)):
        return "/".join(_value(x) for x in v)
    return str(v)


# 생년월일은 판정 결과만 챗봇에 보낸다 (날짜 자체는 외부 AI로 보내지 않는다)
_HIDDEN_ACTUAL = {"birth_date": "생년월일(판정에만 사용, 값 비공개)"}


def _actual(reason: ConditionReason) -> str:
    return _HIDDEN_ACTUAL.get(reason.field) or _value(reason.actual)


def _message(reason: ConditionReason) -> str:
    if reason.field in _HIDDEN_ACTUAL and not reason.checked_by_student:  # 학생 확인 문구에는 값이 없다
        return "신청 기간 중 생일에 따라 만 나이가 달라져 신청 날짜에 따라 결과가 갈려요" if reason.result == "manual" else ""
    return " ".join((reason.message or "").split())


def _criterion(reason: ConditionReason) -> str:
    """기준값을 operator에 맞춰 읽기 쉽게: gte 3.5 → '3.5 이상'."""
    req = _value(reason.required)
    op = reason.operator
    if reason.field == "birth_date":
        if op == "gte":
            return f"{req} 이후 출생"
        if op == "lte":
            return f"{req} 이전 출생"
        if op == "between" and isinstance(reason.required, list) and len(reason.required) == 2:
            start, end = reason.required
            return f"{start or ''}~{end or ''} 출생"
    if op == "gte":
        return f"{req} 이상"
    if op == "lte":
        return f"{req} 이하"
    if op == "in":
        return f"{req} 중 하나"
    if op == "not_in":
        return f"{req} 제외"
    return req  # eq, None(manual 등)


# 원문 파일 종류 → 학생에게 보일 이름. 파일명 규칙은 pipeline/README.md (<ID>_<종류>[_번호].<확장자>)
_FILE_KINDS = {
    "notice": "공고문",
    "guide": "안내문",
    "essay_form": "자기소개서 양식",
    "application_form": "신청서 양식",
    "recommendation_form": "추천서 양식",
}
_MISSING = object()


def source_label(file: Any = _MISSING) -> str:
    """근거가 있는 원문 파일 이름을 학생이 알아볼 이름으로: 'EX-2026-014_guide.pdf' → '안내문'.

    - file 값이 아예 없으면(판정 결과가 아직 file을 넘기지 않음) 어느 파일인지 모르므로 '원문'
    - file이 None이면 공고 원문(notice)이라는 뜻이라 '공고문' (models.py Condition.file 설명과 같음)
    - 같은 종류가 여러 개면 번호를 붙임: '..._notice_2.pdf' → '공고문 2'
    """
    if file is _MISSING:
        return "원문"
    if not file:
        return "공고문"
    stem = str(file).rsplit("/", 1)[-1].rsplit(".", 1)[0]  # EX-2026-009_notice_1
    kind = stem.split("_", 1)[1] if "_" in stem else stem  # notice_1
    num = None
    head, _, tail = kind.rpartition("_")
    if head and tail.isdigit():
        kind, num = head, tail
    label = _FILE_KINDS.get(kind, "첨부 문서")
    return f"{label} {num}" if num else label


def _evidence(reason: ConditionReason) -> str | None:
    """근거 "원문 문구" (공고문 1쪽). 같은 종류 파일이 여러 개면 (공고문 2, 3쪽)."""
    ev = reason.evidence
    if ev is None:
        return None
    label = source_label(getattr(ev, "file", _MISSING))
    if ev.page is None:
        where = label
    elif label[-1].isdigit():
        where = f"{label}, {ev.page}쪽"
    else:
        where = f"{label} {ev.page}쪽"
    return f'근거 "{ev.quote}" ({where})'


def _check_line(reason: ConditionReason) -> str:
    parts = [
        reason.label,
        TYPE_LABELS.get(reason.type, reason.type),
        RESULT_LABELS.get(reason.result, reason.result),
        f"기준 {_criterion(reason)}",
        f"학생 {_actual(reason)}",
    ]
    ev = _evidence(reason)
    if ev:
        parts.append(ev)
    # 학생 값이 있는데 직접 확인이면 코드가 단정하지 않은 이유(예외 조항·비교 불가·프로필로 알 수 없음)가 message에 있다.
    # 이게 없으면 챗봇이 "3.3이라 기준에 못 미쳐요"처럼 미충족으로 말해 버린다.
    if ((reason.result == "manual" and reason.actual is not None) or reason.checked_by_student) and _message(reason):
        parts.append(f"설명 {_message(reason)}")
    guide = _guide(reason)
    if guide:
        parts.append(guide)
    return "- " + " | ".join(parts)


# 줄마다 학생을 어디로 안내할지 서버가 정해 둔다. 챗봇이 칸 종류를 보고 고르면 틀리기 쉬워서(12/11 스모크에서 포털 안내 누락).
_PORTAL_GUIDE = "안내 프로필의 「포털 정보 가져오기」"
_PROFILE_GUIDE = "안내 프로필의 「SSA에서 직접 입력하는 정보」"
_BUTTONS = {
    "required": "버튼 「충족해요」·「충족하지 않아요」",
    "exclude": "버튼 「해당하지 않아요」·「해당해요」",
}


def _guide(reason: ConditionReason) -> str | None:
    """정보 부족 → 입력할 곳, 직접 확인 → 자격 조건의 확인 버튼 이름. 그 밖에는 없음."""
    if reason.waived or reason.type == "preferred":
        return None
    if reason.result == "missing":
        return _PROFILE_GUIDE if reason.field in PROFILE_FIELDS else _PORTAL_GUIDE
    if reason.result == "manual" and reason.check_key:
        return _BUTTONS.get(reason.type)
    return None


def _met_item(reason: ConditionReason) -> str:
    if reason.checked_by_student:  # 학생이 원문을 보고 직접 확인함 (PUT /judge/checks)
        return f"{reason.label}(학생 확인)"
    return f"{reason.label}({_actual(reason)})"


def _deadline(title: str, d: DdayLike | None) -> str | None:
    if d is None:
        return None
    return f"{title} {d.label} ({d.deadline.replace('T', ' ')})"


# 메일 주소·전화번호는 챗봇에 값을 넘기지 않고 화면 위치 안내로 바꾼다.
# SNOWCHAT 가드레일이 메시지 전체(맥락 포함)를 마스킹해서, 값을 넘겨도 챗봇에는 "email"처럼 가려진 글자만 간다 (12/12 확인).
# 학생 화면에는 원래 값이 그대로 보인다.
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# 0으로 시작하는 국내 번호(구분자 있음 또는 숫자 9~11자리), 1588·1644·1899 같은 대표번호. 연도·금액은 건드리지 않음
_PHONE = re.compile(r"(?<![\d-])(?:0\d{1,2}[-.)\s]\d{3,4}[-.\s]\d{4}|0\d{8,10}|1[568]\d{2}-\d{4})(?![\d-])")
NOTE_EMAIL = "(메일 주소는 화면 「기타 확인 사항」에서 확인)"
NOTE_PHONE = "(전화번호는 화면 「기타 확인 사항」에서 확인)"


def hide_contacts(text: str, email: str = NOTE_EMAIL, phone: str = NOTE_PHONE) -> str:
    """글 속 메일 주소·전화번호를 화면 위치 안내로 바꾼다."""
    return _PHONE.sub(phone, _EMAIL.sub(email, text))


def extra_note_lines(scholarship: Any) -> list[str]:
    notes = getattr(scholarship, "extra_notes", None) or []
    return [f"- [{n.kind}] {hide_contacts(' '.join(n.text.split()))}" for n in notes if n.text.strip()]


def extra_notes_block(scholarship: Any) -> str:
    lines = extra_note_lines(scholarship)
    return "[기타 확인 사항]" + ("\n" + "\n".join(lines) if lines else " 없음")


def with_extra_notes(context: str, scholarship: Any) -> str:
    return f"{context}\n{extra_notes_block(scholarship)}" if extra_note_lines(scholarship) else context


MAX_NOTICE_CHARS = 3000


def notice_context(scholarship: Any) -> str:
    lines: list[str] = []
    # 값 대신 "있음"과 화면 위치만 (위 hide_contacts 설명). 챗봇은 그 화면을 안내한다
    contact = [label for label, value in (
        ("제출·문의 메일", getattr(scholarship, "contact_email", None)), ("문의 전화", getattr(scholarship, "contact_phone", None)),
    ) if value]
    if contact:
        lines.append("[제출·문의처] " + "·".join(contact) + " 있음 → 안내 화면 「장학금 요약」의 「제출·문의」에서 확인")
    if extra_note_lines(scholarship):
        lines.append(extra_notes_block(scholarship))
    body = (getattr(scholarship, "notice_text", None) or "").strip()
    if body:
        lines.append("[공고 본문]\n" + (body if len(body) <= MAX_NOTICE_CHARS else body[:MAX_NOTICE_CHARS] + "… (이하 생략)"))
    return "\n".join(lines)


def build_context(
    judge: JudgeResult,
    school: DdayLike | None = None,
    foundation: DdayLike | None = None,
    scholarship: Any = None,
) -> str:
    """JudgeResult(+D-day)를 맥락 블록 문자열로 바꾼다. 같은 입력이면 항상 같은 출력."""
    name = judge.scholarship_name or judge.scholarship_id
    head = [f"{name} ({judge.scholarship_id})"]
    head += [x for x in (_deadline("교내 마감", school), _deadline("재단 마감", foundation)) if x]
    s = judge.summary
    lines = [
        "[장학금] " + " · ".join(head),
        (
            f"[판정] {judge.label} ({judge.status}) — 충족 {s.met} · 미충족 {s.unmet} · "
            f"정보 부족 {s.missing} · 직접 확인 {s.manual}"
            + (f" · 판정 제외 {s.waived}" if s.waived else "")
            + f" (전체 {s.total})"
        ),
    ]

    reasons = list(judge.reasons)
    counted = [r for r in reasons if not r.waived]
    checks = sorted((r for r in counted if r.result != "met"), key=lambda r: _RESULT_ORDER.get(r.result, 9))
    met = [r for r in counted if r.result == "met"]

    lines.append("[확인할 조건]" + ("" if checks else " 없음"))
    lines += [_check_line(r) for r in checks]
    lines.append("[충족한 조건] " + (", ".join(_met_item(r) for r in met) if met else "없음"))
    waived = [r for r in reasons if r.waived]
    if waived:
        lines.append("[판정 제외(택일)] " + ", ".join(f"{r.label}({RESULT_LABELS.get(r.result, r.result)})" for r in waived))

    # 빠진 정보 중 학생이 프로필에 직접 넣는 칸만 (포털 칸은 묻지 않음. 정보 부족 조건은 [확인할 조건]에 그대로 있음)
    profile = list(dict.fromkeys(PROFILE_FIELDS[f] for f in judge.missing_fields if f in PROFILE_FIELDS))
    lines.append("[프로필에서 입력할 정보] " + (", ".join(profile) if profile else "없음"))
    extra = notice_context(scholarship) if scholarship is not None else ""
    if extra:
        lines.append(extra)
    return "\n".join(lines)


def trim_history(
    history: Iterable[Turn], limit: int = MAX_HISTORY_MESSAGES, max_chars: int | None = None,
) -> list[dict[str, str]]:
    """최근 limit개만 남기고, max_chars가 있으면 글자 수 합계가 그 안에 들 때까지 오래된 것부터 버린다.
    맨 앞이 assistant면 user가 나올 때까지 버린다."""
    turns = [{"role": t.role, "content": t.content} for t in history][-limit:] if limit > 0 else []
    if max_chars is not None:
        while turns and sum(len(t["content"]) for t in turns) > max_chars:
            turns.pop(0)
    while turns and turns[0]["role"] != "user":
        turns.pop(0)
    return turns


def build_counsel_messages(
    context: str,
    question: str,
    history: Iterable[Turn] = (),
    limit: int = MAX_HISTORY_MESSAGES,
    max_chars: int | None = None,
) -> list[dict[str, str]]:
    """Studio API에 보낼 messages. 서버가 대화를 저장하지 않으므로 이전 대화를 함께 보낸다.

    맥락 블록은 보내는 목록의 첫 user 메시지 앞에 한 번만 붙인다.
    """
    messages = trim_history(history, limit, max_chars) + [{"role": "user", "content": question}]
    first = messages[0]
    first["content"] = f"{context}\n\n[학생 질문] {first['content']}"
    return messages


# ---------------------------------------------------------------------------
# 목록 상담 (맞춤 목록·캘린더에서 "내 장학금 AI에게 묻기")
# 맥락 블록은 /list 추천순 결과(ListItem)로 만든다. 형식은 studio/counsel/overview_agent.md 「받는 정보」와 같아요.
# 메시지 조립은 공고 상담과 같은 build_counsel_messages를 쓴다.
# ---------------------------------------------------------------------------

OVERVIEW_STATUS_ORDER = ("eligible", "needs_check", "ineligible")
_MISSING_SUFFIX = " 정보 없음"
_MAX_AMOUNT_CHARS = 30
_MAX_CHECK_CHARS = 45
OVERVIEW_MAX_CHECKS = 3  # 공고 한 줄에 보여 줄 확인할 것 수. 나머지는 "외 n개"


class _SummaryLike(Protocol):
    auto_cleared: bool
    unmet: int


class _DdayInfoLike(Protocol):
    deadline: str
    label: str
    closed: bool


class OverviewItem(Protocol):
    scholarship_id: str
    name: str
    status: str
    label: str
    summary: _SummaryLike
    rolling: bool
    closed: bool
    amount: str | None
    dday_school: _DdayInfoLike | None
    dday_foundation: _DdayInfoLike | None
    check_items: list[str]
    missing_fields: list[str]


# 학생이 내 장학 프로필 「SSA에서 직접 입력하는 정보」에 넣는 칸. 포털 값(평점·학적 등)은 챗봇이 묻지 않는다
PROFILE_FIELDS: dict[str, str] = {f: FIELD_LABELS.get(f, f) for f in NOT_PROVIDED_BY_PORTAL}


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "…"


def overview_label(item: OverviewItem) -> str:
    if item.status == "needs_check" and item.summary.auto_cleared:
        return f"{item.label} · 내 조건 충족"
    return item.label


def _open_deadline(item: OverviewItem) -> tuple[str, str] | None:
    """남은 마감 중 가장 빠른 것: (마감 시각 문자열, "재단 D-3 (2026-12-13)"). 없으면 None."""
    open_ = [(d.deadline, f"{title} {d.label} ({d.deadline[:10]})")
             for title, d in (("교내", item.dday_school), ("재단", item.dday_foundation)) if d and not d.closed]
    return min(open_) if open_ else None


def _overview_deadline(item: OverviewItem) -> str:
    nearest = _open_deadline(item)
    if nearest:
        return nearest[1]
    return "상시" if item.rolling else "-"


OVERVIEW_IMMINENT_DAYS = 7  # [마감 임박]: 기준일부터 이 날수 안에 마감되는 장학금


def overview_imminent(items: Iterable[OverviewItem], today: str, days: int = OVERVIEW_IMMINENT_DAYS) -> list[OverviewItem]:
    """기준일부터 days일 안에 마감되는 장학금, 마감 빠른 순 (같으면 목록 순서). 상시 모집은 넣지 않는다.

    모델이 날짜를 직접 비교하면 "이번 주 마감"을 잘못 고른다(12/10 스모크). 그래서 서버가 골라서 넘긴다.
    """
    base = date.fromisoformat(today)
    picked = []
    for order, item in enumerate(items):
        nearest = _open_deadline(item)
        if nearest and not item.rolling and 0 <= (date.fromisoformat(nearest[0][:10]) - base).days <= days:
            picked.append((nearest[0], order, item))
    return [item for _, _, item in sorted(picked, key=lambda x: (x[0], x[1]))]


# ---------- 준비 칸: 공고 JSON에서 자소서·추천서·학적을 코드로 정리 ----------
# 서류 이름을 모델이 읽고 판단하면 틀리기 쉬워서(예: "온라인 지원서 (… essay 3개 문항 …)") 서버가 미리 정리한다.
# "알 수 없음"은 서류 목록이 없거나 "원문 확인" 같은 말뿐일 때. "없음"으로 바꿔 말하면 안 된다(프롬프트 규칙).
_WRITING_KEYWORDS = ("자기소개서", "자소서", "계획서", "essay", "에세이", "답변서")
_RECOMMEND_KEYWORDS = ("추천",)
_VAGUE_DOCUMENT_KEYWORDS = ("원문 확인", "원문에 없음", "세부 목록", "공고문 확인")
_NO_DOCUMENT_KEYWORDS = ("별도 신청절차 없음",)


def _has(text: str, keywords: Iterable[str]) -> bool:
    low = text.casefold()
    return any(k.casefold() in low for k in keywords)


def _documents_known(scholarship: Any) -> bool:
    """서류 목록으로 "없음"을 말할 수 있는가: 목록이 있고, 원문을 보라는 말뿐인 서류가 없다."""
    names = [d.name for d in scholarship.documents]
    return bool(names) and not any(_has(n, _VAGUE_DOCUMENT_KEYWORDS) for n in names)


def _writing(scholarship: Any) -> str:
    docs = list(scholarship.documents)
    app = scholarship.application
    if any(f.required and f.feedback_upload for f in app.forms) or app.essays:
        return "필요"
    if any(d.required and _has(d.name, _WRITING_KEYWORDS) for d in docs):
        return "필요"
    if any(_has(d.name, _WRITING_KEYWORDS) for d in docs) or any(f.feedback_upload for f in app.forms):
        return "선택"
    return "없음" if _documents_known(scholarship) else "알 수 없음"


def _recommendation(scholarship: Any) -> str:
    docs = list(scholarship.documents)
    rec = scholarship.application.recommendation
    if (rec is not None and rec.required) or any(d.required and _has(d.name, _RECOMMEND_KEYWORDS) for d in docs):
        return "필수"
    if any(_has(d.name, _RECOMMEND_KEYWORDS) for d in docs):
        return "선택"
    if (rec is not None and rec.required is False) or _documents_known(scholarship):
        return "없음"
    return "알 수 없음"


def _enrollment(scholarship: Any) -> str:
    conds = [c for c in scholarship.conditions if c.field == "enrollment_status"]
    if any(c.op == "manual" for c in conds):
        return "직접 확인"
    values = lambda c: c.value if isinstance(c.value, list) else [c.value]  # noqa: E731
    if any(c.type == "exclude" and "휴학" in values(c) for c in conds):
        return "휴학생 제외"
    required = [v for c in conds if c.type == "required" for v in values(c)]
    if "휴학" in required:
        return "휴학생도 가능"
    if required:
        return "재학생만"
    if any(c.field == "other" and ("휴학" in c.evidence or "재학" in c.evidence) for c in scholarship.conditions):
        return "직접 확인"
    return "공고에 조건 없음"


def overview_prep(scholarship: Any) -> str:
    """준비 칸 한 줄: "자소서·계획서 필요 · 추천서 필수 · 학적 재학생만". 공고 JSON(Scholarship)으로만 계산한다."""
    if any(_has(d.name, _NO_DOCUMENT_KEYWORDS) for d in scholarship.documents):
        writing = recommendation = "없음"
    else:
        writing, recommendation = _writing(scholarship), _recommendation(scholarship)
    return f"자소서·계획서 {writing} · 추천서 {recommendation} · 학적 {_enrollment(scholarship)}"


def _overview_checks(item: OverviewItem) -> str:
    if item.status == "ineligible":
        return f"미충족 조건 {item.summary.unmet}개"
    if not item.check_items:
        return "-"
    # 원문 한 문장에서 조건이 여러 개 나오면 문구가 같다(예: "만 24세 이하의 둘째아 이상 자녀"). 개수는 그대로, 문구는 한 번만
    # 직접 확인에는 번호를 붙인다. 챗봇이 [확인 버튼 공고ID 번호]로 가리키면 서버가 manual_groups의 같은 번호로 찾는다
    unique = list(dict.fromkeys(item.check_items))
    shown, number = [], 0
    for c in unique:
        if c.endswith(_MISSING_SUFFIX):
            label = f"정보 없음: {c[: -len(_MISSING_SUFFIX)]}"
        elif c == NO_CONDITIONS_NOTE:
            label = f"직접 확인: {_cut(c, _MAX_CHECK_CHARS)}"
        else:
            number += 1
            label = f"직접 확인 {number}: {_cut(c, _MAX_CHECK_CHARS)}"
        if len(shown) < OVERVIEW_MAX_CHECKS:
            shown.append(label)
    rest = len(unique) - len(shown)
    return f"확인할 것 {len(item.check_items)}개: " + ", ".join(shown) + (f" 외 {rest}개" if rest else "")


_KEY_SUFFIX = re.compile(r"#\d+$")
CHECK_TAG = re.compile(r"\[\s*확인 버튼\s+([A-Z]{2}-\d{4}-\d{3})(?:\s+(\d{1,2}))?\s*\]")
MAX_SUGGESTIONS = 5  # 답 하나에 띄울 확인 버튼 묶음 수


def manual_groups(result: Any) -> list[tuple[str, str, list[str]]]:
    """판정 결과에서 학생이 확인할 수 있는 직접 확인 조건을 문구별로 묶는다: [(문구, 필수·제외, 조건 키들)].

    순서와 묶음은 목록 맥락의 "직접 확인 n"과 같다 (check_items 순서, 같은 문구는 하나로).
    한 문장에서 조건이 둘 나오면(예: "만 24세 이하의 둘째아 이상 자녀") 버튼 하나로 둘 다 확인한다.
    """
    groups: dict[str, tuple[str, list[str]]] = {}
    for r in result.reasons:
        if not r.check_key or r.result != "manual" or r.waived or r.type == "preferred":
            continue
        text = _KEY_SUFFIX.sub("", r.check_key)
        kind, keys = groups.setdefault(text, (r.type, []))
        keys.append(r.check_key)
    return [(text, kind, keys) for text, (kind, keys) in groups.items()]


def parse_check_tags(answer: str) -> tuple[str, list[tuple[str, int | None]]]:
    """답에서 [확인 버튼 공고ID 번호] 표시를 찾아 지운다. 돌려주는 값: (표시를 지운 답, [(공고 ID, 번호 또는 None)])."""
    tags = [(m.group(1), int(m.group(2)) if m.group(2) else None) for m in CHECK_TAG.finditer(answer)]
    clean = CHECK_TAG.sub("", answer)
    clean = re.sub(r"[ \t]+\n", "\n", clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return clean, list(dict.fromkeys(tags))


def overview_profile_fields(items: Iterable[OverviewItem]) -> list[tuple[str, int]]:
    """확인 필요 공고에서 빠진 프로필 직접 입력 칸(PROFILE_FIELDS)과 그 공고 수. 많은 순, 같으면 목록에서 먼저 나온 것.

    포털이 주는 칸(평점 등)이 비어 있어도 넣지 않는다. 학생이 채팅으로 알려 줄 값이 아니라서.
    """
    counts: dict[str, int] = {}
    for item in items:
        if item.status != "needs_check":
            continue
        for field in dict.fromkeys(f for f in item.missing_fields if f in PROFILE_FIELDS):
            label = PROFILE_FIELDS[field]
            counts[label] = counts.get(label, 0) + 1
    return sorted(counts.items(), key=lambda kv: -kv[1])  # sorted는 안정 정렬이라 동점이면 먼저 나온 것


def build_overview_context(
    items: Iterable[OverviewItem],
    *,
    today: str,
    scope: Literal["맞춤 목록", "캘린더"] = "맞춤 목록",
    prep: Mapping[str, str] | None = None,
    notes: Mapping[str, list[str]] | None = None,
) -> str:
    """추천순 ListItem 목록을 목록 상담 맥락 블록으로 바꾼다. 마감이 모두 지난 공고는 뺀다.

    prep: 공고 ID → 준비 칸(overview_prep). 없는 공고는 "-"
    notes: 공고 ID → 기타 확인 사항 줄(extra_note_lines, 메일·전화는 이미 화면 위치 안내로 바뀐 것). 목록 순서대로 적는다
    """
    open_items = [i for i in items if not i.closed]
    labels: dict[str, str] = {}
    counts: dict[str, int] = {}
    for item in open_items:
        labels.setdefault(item.status, item.label)
        counts[item.status] = counts.get(item.status, 0) + 1
    summary = " · ".join(f"{labels[s]} {counts[s]}" for s in OVERVIEW_STATUS_ORDER if counts.get(s))

    lines = [f"[상담 범위] {scope}", f"[기준일] {today}", f"[내 판정 요약] {summary or '없음'}"]
    imminent = overview_imminent(open_items, today)
    lines.append(f"[마감 임박] {OVERVIEW_IMMINENT_DAYS}일 안, 마감 빠른 순" if imminent else "[마감 임박] 없음")
    lines += [f"- {i.name} | {i.scholarship_id} | {overview_label(i)} | {_overview_deadline(i)}" for i in imminent]
    prep = prep or {}
    lines.append("[장학금 목록]" + ("" if open_items else " 없음"))
    lines += [
        f"- {i.name} | {i.scholarship_id} | {overview_label(i)} | {_overview_deadline(i)} | "
        f"{_cut(i.amount, _MAX_AMOUNT_CHARS) if i.amount else '-'} | {prep.get(i.scholarship_id, '-')} | {_overview_checks(i)}"
        for i in open_items
    ]
    notes = notes or {}
    note_lines = [f"- {i.name} | {i.scholarship_id} | {line.removeprefix('- ')}"
                  for i in open_items for line in notes.get(i.scholarship_id, [])]
    lines.append("[기타 확인 사항]" + ("" if note_lines else " 없음"))
    lines += note_lines
    fields = overview_profile_fields(open_items)
    lines.append("[프로필에서 입력할 정보] " + (", ".join(f"{label} (확인 전 {n}건)" for label, n in fields) if fields else "없음"))
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# 지원서 피드백 (초안 점검·소재 찾기)
# 맥락 블록은 공고 JSON에서 만든다. 학생 프로필은 넣지 않는다.
# 형식은 studio/feedback/feedback_agent.md, coach_agent.md 「받는 정보」와 같아요.
# ---------------------------------------------------------------------------

# 한 번 호출에 보내는 이전 대화 수 (소재 찾기). 질문 7개 + 정리 + 문단 쓰기(구성 3~4단계)까지 담을 수 있게.
# 맥락 블록은 남은 대화의 첫 학생 메시지에 다시 붙으므로 잘려도 공고 정보는 잃지 않는다.
MAX_COACH_HISTORY_MESSAGES = 30
# 이전 대화 글자 수 합계 상한. 넘으면 오래된 것부터 버린다 (한 번 호출에 보내는 양이 끝없이 커지지 않게. 정상 대화는 이보다 훨씬 짧다)
MAX_COACH_HISTORY_CHARS = 16000


def _weighted_evaluation(scholarship: Any) -> list[Any]:
    """배점이 하나라도 있는 application.evaluation. 배점 없는 evaluation은 '서류 심사·면접' 같은 전형 단계인 경우가 많다."""
    app = getattr(scholarship, "application", None)
    items = list(getattr(app, "evaluation", None) or [])
    return items if any(e.weight is not None for e in items) else []


def evaluation_criteria(scholarship: Any) -> list[str]:
    """피드백 기준이 되는 평가 요소 이름.

    1. 배점이 있는 application.evaluation (예: 예술활동의 전문성 50%)
    2. 없으면 evaluation_points (공고의 내용 기준, 예: 교회에 가치 있다고 판단되는 주제 연구)
    3. 그것도 없으면 배점 없는 application.evaluation (전형 단계라도 없는 것보다 낫다)
    """
    weighted = _weighted_evaluation(scholarship)
    if weighted:
        return [e.item for e in weighted]
    points = list(getattr(scholarship, "evaluation_points", None) or [])
    if points:
        return points
    app = getattr(scholarship, "application", None)
    return [e.item for e in (getattr(app, "evaluation", None) or [])]


def _evaluation_lines(scholarship: Any) -> list[str]:
    weighted = {e.item: e.weight for e in _weighted_evaluation(scholarship)}
    return [
        f"{i}. {name}" + (f" (배점 {round(weighted[name] * 100)}%)" if weighted.get(name) is not None else "")
        for i, name in enumerate(evaluation_criteria(scholarship), 1)
    ]


# 작성 규칙 중 지원서 글쓰기에 관한 것만 (제출처·메일 제목 같은 접수 규칙은 뺀다)
_WRITING_RULE = re.compile(r"자기\s?소개서|학업\s?계획서|계획서|분량|글자|\d[\d,]*\s*자|작성|서식|글꼴|pt\b")


def _essay_line(essay: Any, number: int) -> str:
    """'- 문항 0 | 제목 | "원문" | 분량 …'. 번호는 공고 문항 순서(0부터)로, 코치·점검이 문항을 번호로 가리킬 때 쓴다."""
    title = f"{essay.title} | " if getattr(essay, "title", None) else ""
    limit = f" | 분량 {essay.limit}" if getattr(essay, "limit", None) else ""
    return f"- 문항 {number} | {title}\"{essay.prompt}\"{limit}"


def build_application_context(
    scholarship: Any,
    essay_index: int | None = None,
    school: DdayLike | None = None,
    foundation: DdayLike | None = None,
) -> str:
    """공고 1건의 지원서 기준(취지·평가 요소·문항·작성 규칙·AI 규정)을 맥락 블록으로. 같은 입력이면 항상 같은 출력.

    essay_index를 주면 그 문항만, 없으면 모든 문항을 넣는다.
    """
    app = getattr(scholarship, "application", None)
    head = [f"{scholarship.name} ({scholarship.id})"]
    head += [x for x in (_deadline("교내 마감", school), _deadline("재단 마감", foundation)) if x]
    lines = ["[장학금] " + " · ".join(head)]
    lines.append("[장학 취지] " + (scholarship.purpose or "없음"))

    evaluation = _evaluation_lines(scholarship)
    lines.append("[평가 요소]" + ("" if evaluation else " 없음"))
    lines += evaluation

    numbered = list(enumerate(getattr(app, "essays", None) or []))
    if essay_index is not None and 0 <= essay_index < len(numbered):
        numbered = [numbered[essay_index]]
    lines.append("[문항]" + ("" if numbered else " 없음 (공고 본문과 첨부 양식에서 찾지 못함)"))
    lines += [_essay_line(e, i) for i, e in numbered]

    rules = [r for r in (getattr(app, "writing_rules", None) or []) if _WRITING_RULE.search(r)]
    lines.append("[작성 규칙] " + (" / ".join(rules) if rules else "없음"))
    lines.append("[AI 활용 규정] " + (getattr(app, "ai_policy", None) or "없음"))
    return "\n".join(lines)


def build_review_messages(
    context: str,
    draft: str,
    count_line: str,
    sentences: list[str] | None = None,
    plan: str | None = None,
    essay_index: int | None = None,
    others: Iterable[tuple[int, Any, str]] = (),
) -> list[dict[str, str]]:
    """초안 점검은 한 번 호출로 끝난다. 글자 수는 서버가 센 값을 넣는다(AI가 세지 않게).

    - [문장 목록]: 초안을 서버가 나눈 문장. 번호와 글자 수(코드 계산)가 붙어 있고, 챗봇은 문장을 번호로만 가리킨다.
    - [글의 구성]: 소재 찾기에서 받은 소재 메모·글의 구성. 없으면 "없음".
    - [다른 문항 초안]: 같은 공고 다른 문항의 초안. 문항 번호(0부터)와 제목. 없으면 "없음".
    """
    from app.services.text_count import count_text  # 런타임 의존을 지원서 피드백 경로에만 둔다

    lines = [context, f"[글자 수] {count_line}"]
    if essay_index is not None:
        lines.append(f"[지금 문항 번호] {essay_index}")
    sentence_lines = [f"{i}. ({count_text(s).chars_with_spaces}자) {s}" for i, s in enumerate(sentences or [], 1)]
    lines.append("[문장 목록]" + ("\n" + "\n".join(sentence_lines) if sentence_lines else " 없음"))
    lines.append("[글의 구성]" + (f"\n{plan}" if plan else " 없음"))
    other_blocks = [f"- 문항 {i} | {getattr(e, 'title', None) or '문항'} | \"{e.prompt}\"\n{text}" for i, e, text in others]
    lines.append("[다른 문항 초안]" + ("\n" + "\n".join(other_blocks) if other_blocks else " 없음"))
    lines.append(f"\n[초안]\n{draft}")
    return [{"role": "user", "content": "\n".join(lines)}]


# 학생이 붙여 넣는 경험 목록 최대 길이 (엑셀·시트 복사, 텍스트 나열)
MAX_EXPERIENCES_CHARS = 4000


def format_experiences(text: str | None) -> str | None:
    """붙여 넣은 경험 목록을 맥락 블록용으로. 엑셀·시트 복사 표와 마크다운 표를 "칸 | 칸"으로 정리한다
    (services/experience_file.py normalize_experience_text: 구분선·바깥 |·<br> 정리, 셀 안 줄바꿈 합침, 빈 칸 '-')."""
    if not text:
        return None
    return "\n".join(normalize_experience_text(text)) or None


def build_draft_messages(
    context: str,
    masters: Iterable[tuple[str, str, str]],
    experiences: str | None,
    memo: str | None = None,
    limit: str | None = None,
    adjust: str | None = None,
    notes: str = "[기타 확인 사항] 없음",
    others: str | None = None,
    plan: str | None = None,
) -> list[dict[str, str]]:
    """초안 작성은 한 번 호출로 끝난다 (분량 재시도는 [분량 조정]을 붙인 새 호출). 같은 입력이면 항상 같은 출력.

    - masters: (항목 id, 항목 제목, 학생 글). 학생이 쓴 항목만, 틀의 순서대로. 없으면 [마스터 자소서] 없음.
    - experiences: 화면이 합친 경험 목록 (format_experiences로 정리). 없으면 없음.
    - limit: "공백 포함 1,000자 이내"처럼 단위가 있는 분량 (코드가 정함). adjust: 지난 초안 글자 수(코드가 센 값).
    - plan: 소재 찾기 대화에서 정리한 소재 메모·글의 구성(또는 전체 소재 배분). 있으면 초안이 그 소재를 중심으로 쓴다. 없으면 [소재 계획] 없음.
    - others: 같은 지원서의 다른 문항 제목과 이미 쓴 글 (겹치지 않게 재료를 나누는 데만 쓴다). 없으면 [다른 문항] 없음.
    - 챗봇 프롬프트의 「받는 정보」 블록 이름과 같아야 한다 (studio/feedback/draft_agent.md).
    """
    master_blocks = [f"## {item_id} | {title}\n{text}" for item_id, title, text in masters]
    formatted = format_experiences(experiences)
    lines = [
        context,
        notes,
        "[분량] " + (limit or "없음"),
        "[분량 조정] " + (adjust or "없음"),
        "[마스터 자소서]" + (("\n" + "\n\n".join(master_blocks)) if master_blocks else " 없음"),
        "[경험 목록]" + (("\n" + formatted) if formatted else " 없음"),
        "[학생 메모] " + ((memo or "").strip() or "없음"),
        "[소재 계획]" + ((chr(10) + plan.strip()) if (plan or "").strip() else " 없음"),
        "[다른 문항] " + ((others or "").strip() or "없음"),
    ]
    return [{"role": "user", "content": "\n".join(lines)}]


def build_fit_messages(
    context: str,
    masters: Iterable[tuple[str, str, str]],
    experiences: str | None,
    notes: str = "[기타 확인 사항] 없음",
) -> list[dict[str, str]]:
    """적합성 분석은 한 번 호출로 끝난다. 초안 챗봇의 [모드] 블록으로 분석 모드를 켠다 (블록이 없으면 초안 작성).

    - 블록 이름은 초안 작성과 같고(마스터 자소서·경험 목록), 분량·학생 메모는 없다. 같은 입력이면 항상 같은 출력.
    """
    master_blocks = [f"## {item_id} | {title}\n{text}" for item_id, title, text in masters]
    formatted = format_experiences(experiences)
    lines = [
        context,
        "[모드] 적합성 분석",
        notes,
        "[마스터 자소서]" + (("\n" + "\n\n".join(master_blocks)) if master_blocks else " 없음"),
        "[경험 목록]" + (("\n" + formatted) if formatted else " 없음"),
    ]
    return [{"role": "user", "content": "\n".join(lines)}]


def build_coach_messages(
    context: str,
    message: str,
    history: Iterable[Turn] = (),
    experiences: str | None = None,
    scope: str = "essay",
    essay_count: int = 0,
    carry_over: str | None = None,
) -> list[dict[str, str]]:
    """소재 찾기 대화. 상담과 같은 방식으로 첫 학생 메시지 앞에 맥락 블록을 붙인다.

    - [범위]: 지원서 전체(문항별로 소재를 배분) 또는 문항 하나(구성·문단 쓰기).
    - [경험 목록]: 서버가 대화를 저장하지 않으므로 화면이 매번 같이 보낸다.
    - [이전 정리]: 「전체」 범위에서 이 문항에 배분된 소재. 문항 범위 코치가 이어받는다.
    """
    scope_line = f"지원서 전체 (문항 {essay_count}개)" if scope == "all" else "문항 하나"
    formatted = format_experiences(experiences)
    carried = (carry_over or "").strip()
    context = (
        context
        + f"\n[범위] {scope_line}"
        + "\n[경험 목록]" + (("\n" + formatted) if formatted else " 없음")
        + "\n[이전 정리]" + (("\n" + carried) if carried else " 없음")
    )
    return build_counsel_messages(context, message, history, limit=MAX_COACH_HISTORY_MESSAGES, max_chars=MAX_COACH_HISTORY_CHARS)
>>>>>>> Stashed changes
