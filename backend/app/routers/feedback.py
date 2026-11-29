"""/feedback: 지원서 초안 점검과 소재 찾기 대화

POST /feedback/review: 붙여 넣은 초안을 공고의 평가 요소별로 점검 (지원서 점검 챗봇, 프롬프트가 지시한 JSON을 텍스트로 받음).
                       v2: 막연한 문장 구체화 질문(B), 분량 맞추기(C), 글의 구성대로 썼는지(D), 여러 문항 함께 점검(F)
POST /feedback/coach : 깔때기 질문으로 학생 자신의 소재를 끌어내는 대화 (지원서 코치 챗봇, 멀티턴).
                       붙여 넣은 경험 목록이 있으면 그 안에서 맞는 경험을 먼저 추천하고, 끝에 글의 구성을 제안

- 입력은 붙여넣기만 받는다 (파일 업로드 없음). 초안과 대화는 저장하지 않고, 로그에는 글자 수만 남긴다.
- 개인정보 마스킹은 두 챗봇의 Studio 가드레일 노드가 맡는다 (상담 챗봇과 같은 설정).
- 글자 수는 코드가 센다. 챗봇이 돌려준 근거 문장은 초안에 실제로 있는지 서버가 다시 확인한다.
- 초안은 서버가 문장으로 나눠 번호와 글자 수를 붙여 보낸다. 챗봇은 문장을 번호로만 고르고(B·C),
  서버가 번호를 초안 원문 문장으로 바꾸고 줄인 뒤 길이를 다시 계산한다. AI는 글자 수를 세지 않는다.
- SSA는 지원서를 대신 써 주지 않는다. 대필 금지 규칙은 studio/feedback/의 프롬프트에 있다.

담당: ③ SNOWCHAT (글자 수 계산 services/text_count.py는 ①)
"""
from __future__ import annotations

import json
import re
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.routers.chat import ERROR_RESPONSES, ChatTurn
from app.routers.judge import read_dday
from app.services.experience_file import MAX_FILE_BYTES, ExperienceFileError, convert_experience_file
from app.services.scholarships import get_scholarship
from app.services.text_count import (
    Limit,
    count_text,
    length_after_removing,
    limit_status,
    measure,
    normalize,
    parse_limit,
    split_sentences,
)
from app.snowchat.client import SnowchatClient, SnowchatError, get_settings, get_snowchat_client
from app.snowchat.logs import log_llm_call, new_request_id
from app.snowchat.messages import (
    MAX_EXPERIENCES_CHARS,
    build_application_context,
    build_coach_messages,
    build_review_messages,
    evaluation_criteria,
)

router = APIRouter(prefix="/feedback", tags=["feedback"])

CriterionStatus = Literal["충족", "보완 필요", "판단 어려움", "서류로 평가", "면접으로 평가"]

# 글이 아니라 증빙 서류·면접으로 평가되는 요소. 챗봇이 '판단 어려움'으로 둔 요소만 코드가 이 이름표로 바꾼다
# (챗봇이 충족·보완 필요로 본 요소는 그대로 둔다). 이름표 판정은 코드, 프롬프트는 그대로.
_INTERVIEW_WORDS = ("면접", "인터뷰", "구술")
_DOCUMENT_WORDS = (
    "성적", "학점", "평점", "gpa", "석차", "등수", "소득", "분위", "가계", "재산", "기초생활", "차상위",
    "수상", "자격증", "자격", "어학", "토익", "toeic", "토플", "toefl", "봉사 시간", "봉사시간", "출석", "증빙", "서류", "추천서",
)
_PROOF_ADVICE = {
    "서류로 평가": "지원서 글보다 제출 서류(증명서·증빙)로 평가되는 요소예요. 서류를 빠짐없이 챙겨 주세요.",
    "면접으로 평가": "지원서 글보다 면접에서 평가되는 요소예요.",
}


def _proof_status(criterion: str) -> str | None:
    """평가 요소 이름으로 '서류로 평가'·'면접으로 평가'를 정한다. 해당 없으면 None."""
    name = criterion.lower()
    if any(w in name for w in _INTERVIEW_WORDS):
        return "면접으로 평가"
    if any(w in name for w in _DOCUMENT_WORDS):
        return "서류로 평가"
    return None
NOT_CONFIGURED = (503, "지원서 AI 기능이 아직 준비되지 않았어요. 평가 요소를 보며 직접 점검해 주세요.")


# ---------- 요청·응답 ----------

class OtherAnswer(BaseModel):
    essay_index: int = Field(ge=0)
    draft: str = Field(min_length=1, max_length=6000)


class ReviewRequest(BaseModel):
    scholarship_id: str
    essay_index: int | None = Field(default=None, ge=0, description="공고 문항 번호(0부터). 문항이 없는 공고는 비움")
    draft: str = Field(min_length=1, max_length=6000, description="학생이 직접 쓴 초안. 저장하지 않음")
    limit_override: str | None = Field(
        default=None, max_length=40,
        description="공고 데이터에 분량이 없을 때 학생이 양식에서 보고 넣은 분량 (예: 1,000자 이내, 2000byte). 공고 분량이 있으면 무시",
    )
    plan: str | None = Field(default=None, max_length=3000, description="소재 찾기에서 받은 소재 메모·글의 구성 (D)")
    other_answers: list[OtherAnswer] = Field(default_factory=list, max_length=8, description="같은 공고 다른 문항의 초안 (F)")


class TextCountInfo(BaseModel):
    chars_with_spaces: int
    chars_without_spaces: int
    bytes_cp949: int = Field(description="한글 2바이트(CP949) 기준 바이트 수")
    limit: str | None = Field(default=None, description="분량 표현 그대로 (공고 원문 또는 학생 입력)")
    limit_source: Literal["공고", "직접 입력"] | None = None
    limit_unit: Literal["chars", "bytes"] | None = Field(default=None, description="chars: 공백 포함 글자 수 기준, bytes: CP949 바이트 기준")
    limit_status: Literal["over", "under", "ok"] | None = Field(default=None, description="제한을 읽을 수 없으면 null")


class CriterionFeedback(BaseModel):
    criterion: str = Field(description="공고 평가 요소 이름 그대로")
    status: CriterionStatus
    evidence: str | None = Field(default=None, description="초안에서 그대로 옮긴 문장. 초안에 없으면 서버가 null로 바꿈")
    advice: str | None = Field(default=None, description="보완 방향 (고쳐 쓴 문장 아님)")


class QuestionFit(BaseModel):
    status: Literal["충족", "보완 필요"]
    advice: str | None = None


class VagueSentence(BaseModel):
    sentence: str = Field(description="초안 원문 문장 (서버가 번호로 찾아 넣음)")
    chars: int
    question: str = Field(description="이 문장을 구체적으로 만들 질문 (고쳐 쓴 문장 아님)")


class TrimCandidate(BaseModel):
    sentence: str
    chars: int
    reason: str | None = None


class ExpandHint(BaseModel):
    target: str = Field(description="더 보여 줄 평가 요소 이름 또는 '문항'")
    advice: str


class LengthFix(BaseModel):
    status: Literal["over", "under"]
    current: int = Field(description="지금 길이 (limit_unit 단위)")
    target: int = Field(description="넘침이면 최대, 모자람이면 최소")
    unit: Literal["chars", "bytes"]
    trim: list[TrimCandidate] = Field(default_factory=list, description="넘칠 때 줄일 후보 문장")
    after_trim: int | None = Field(default=None, description="후보 문장을 모두 뺐을 때 길이 (코드 계산)")
    after_trim_status: Literal["over", "under", "ok"] | None = None
    expand: list[ExpandHint] = Field(default_factory=list, description="모자랄 때 더 보여 줄 곳")


class PlanStep(BaseModel):
    step: str = Field(description="글의 구성 단계 이름")
    status: Literal["있음", "약함", "없음"]
    advice: str | None = None


class CrossIssue(BaseModel):
    type: Literal["중복", "불일치", "빠짐"]
    essays: list[int] = Field(description="관련 문항 번호(0부터)")
    detail: str


class ReviewResponse(BaseModel):
    request_id: str
    scholarship_id: str
    essay_index: int | None
    count: TextCountInfo
    summary: str
    question_fit: QuestionFit | None = Field(default=None, description="문항이 묻는 것에 답했는지. 문항이 없으면 null")
    criteria: list[CriterionFeedback]
    vague: list[VagueSentence] = Field(default_factory=list, description="막연한 문장과 구체화 질문 (B)")
    length_fix: LengthFix | None = Field(default=None, description="분량이 넘치거나 모자랄 때 (C)")
    plan_check: list[PlanStep] = Field(default_factory=list, description="글의 구성 단계별로 초안에 있는지 (D, plan을 보냈을 때)")
    cross_check: list[CrossIssue] = Field(default_factory=list, description="여러 문항 사이 중복·불일치·빠짐 (F, other_answers를 보냈을 때)")
    credits: float | None = None
    elapsed_ms: int


class CoachRequest(BaseModel):
    scholarship_id: str
    essay_index: int | None = Field(default=None, ge=0, description="scope가 essay일 때 문항 번호(0부터). 비우면 첫 문항")
    scope: Literal["essay", "all"] = Field(default="essay", description="essay: 문항 하나 깊이 파기, all: 지원서 전체 소재 배분")
    carry_over: str | None = Field(default=None, max_length=2000, description="「전체」에서 이 문항에 배분된 소재 (scope가 essay일 때)")
    message: str = Field(min_length=1, max_length=3000, description="학생 답 또는 문단 쓰기 단계의 문단")
    experiences: str | None = Field(
        default=None, max_length=MAX_EXPERIENCES_CHARS,
        description="학생이 붙여 넣은 경험 목록(엑셀·시트 복사 또는 텍스트 나열). 저장하지 않음. 대화마다 같이 보냄",
    )
    history: list[ChatTurn] = Field(default_factory=list, max_length=40, description="이전 대화 (오래된 것부터)")


class ExperienceFileResponse(BaseModel):
    text: str = Field(description="경험 목록 텍스트. 표는 한 행이 '칸 | 칸' 한 줄")
    truncated: bool = Field(description="4,000자를 넘어 뒤를 잘랐으면 true")
    kind: str = Field(description="읽은 형식 (xlsx, csv, md, txt, docx, pdf 등)")


class CoachResponse(BaseModel):
    request_id: str
    answer: str
    credits: float | None = None
    elapsed_ms: int


# ---------- 공통 ----------

def _load(scholarship_id: str, essay_index: int | None, default_first: bool = True):
    """공고와 문항을 읽는다. default_first면 문항 번호가 없을 때 첫 문항으로 (지원서 전체 범위는 False)."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    essays = scholarship.application.essays if scholarship.application else []
    if essay_index is not None and essay_index >= len(essays):
        raise HTTPException(status_code=422, detail="이 공고에 없는 문항이에요.")
    if essay_index is None and essays and default_first:
        essay_index = 0
    return scholarship, essays, essay_index


def _call(client: SnowchatClient, bot_id: str | None, feature: str, scholarship_id: str, messages: list[dict[str, str]]):
    if not bot_id:
        raise HTTPException(status_code=NOT_CONFIGURED[0], detail=NOT_CONFIGURED[1])
    request_id = new_request_id()
    log = dict(
        request_id=request_id, feature=feature, bot_id=bot_id, scholarship_id=scholarship_id, status=None,
        turns=len(messages), input_chars=sum(len(m["content"]) for m in messages),
    )
    try:
        result = client.chat(bot_id, messages)
    except SnowchatError as exc:
        log_llm_call(**log, output_chars=0, credits=None, elapsed_ms=None, http_status=exc.http_status, error=exc.kind)
        status_code, detail = ERROR_RESPONSES.get(exc.kind, (502, "AI 응답을 받지 못했어요."))
        if exc.kind == "not_configured":
            status_code, detail = NOT_CONFIGURED
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        raise HTTPException(status_code=status_code, detail=detail, headers=headers) from exc
    log_llm_call(
        **log, output_chars=len(result.content), credits=result.credits,
        elapsed_ms=result.elapsed_ms, http_status=result.http_status, finish_reason=result.finish_reason,
    )
    return request_id, result


def _squash(text: str) -> str:
    """공백·줄바꿈 차이를 무시하고 비교하려고 모든 공백을 지운다."""
    return re.sub(r"\s+", "", text)


def _load_json_object(text: str) -> dict:
    """답에서 { … } 부분만 꺼내 dict로. 코드 블록 표시나 앞뒤 설명은 무시한다."""
    s = text.strip()
    if s.startswith("```"):
        s = s.strip("`").removeprefix("json").strip()
    start, end = s.find("{"), s.rfind("}")
    if start < 0 or end < 0:
        raise ValueError("JSON 객체가 없어요")
    data = json.loads(s[start : end + 1])
    if not isinstance(data, dict):
        raise ValueError("JSON 객체가 아니에요")
    return data


def _unwrap(data: dict) -> dict:
    """Studio JSON 출력의 스키마 필드 때문에 한 겹 감싸져 와도 읽는다.

    - {"result": "{\\"summary\\": …}"}: 문자열 필드 안에 JSON이 들어 있는 경우 (스키마 필드를 string 하나로 둔 경우)
    - {"summary": …, "question_fit": "{…}", "criteria": "[…]"}: 하위 값이 JSON 문자열인 경우
    """
    if "summary" not in data:
        for value in data.values():
            if isinstance(value, dict) and "summary" in value:
                data = value
                break
            if isinstance(value, str) and "summary" in value:
                try:
                    inner = _load_json_object(value)
                except (ValueError, json.JSONDecodeError):
                    continue
                if "summary" in inner:
                    data = inner
                    break
    for key in ("question_fit", "criteria"):
        value = data.get(key)
        if isinstance(value, str) and value.strip()[:1] in ("{", "["):
            try:
                data[key] = json.loads(value)
            except json.JSONDecodeError:
                pass
    return data


def _text(value, limit: int = 300) -> str | None:
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else None


def _sentence_no(value, total: int) -> int | None:
    try:
        no = int(value)
    except (TypeError, ValueError):
        return None
    return no if 1 <= no <= total else None


def _missing_criterion(criterion: str) -> dict:
    proof = _proof_status(criterion)
    return {"criterion": criterion, "status": proof or "판단 어려움", "evidence": None, "advice": _PROOF_ADVICE[proof] if proof else None}


def parse_review(
    content: str,
    criteria: list[str],
    draft: str,
    has_question: bool,
    sentences: list[str] | None = None,
    length_state: str | None = None,
    has_plan: bool = False,
    essay_indexes: set[int] | None = None,
) -> dict:
    """챗봇 JSON을 검증해서 화면에 줄 모양으로 맞춘다. 읽을 수 없으면 ValueError.

    v2 항목은 서버가 보낸 조건에서만 받는다: 문장 번호는 sentences 범위 안만, 줄일 후보(trim)는 넘칠 때만,
    더 보여 줄 곳(expand)은 모자랄 때만, plan_check는 plan을 보냈을 때만, cross_check는 여러 문항일 때만.
    아래 dict의 vague·trim은 문장 번호(no)로 돌려주고, 원문 문장과 길이 계산은 review()가 한다.

    - 평가 요소는 공고에 있는 이름만 남기고, 빠진 요소는 '판단 어려움'으로 채운다 (공고 순서대로).
    - '판단 어려움' 중 성적·소득·수상처럼 서류로, 면접으로 평가되는 요소는 '서류로 평가'·'면접으로 평가'로 바꾼다.
    - 근거 문장이 초안에 그대로 없으면 null로 바꾼다 (지어낸 인용을 화면에 보이지 않게).
    - 텍스트 출력, JSON 출력(스키마 필드로 감싼 모양) 모두 읽는다.
    """
    data = _unwrap(_load_json_object(content))

    draft_key = _squash(draft)
    by_name: dict[str, dict] = {}
    for item in data.get("criteria") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("criterion") or "").strip()
        match = next((c for c in criteria if _squash(c) == _squash(name)), None)
        if match is None or match in by_name:
            continue
        status = item.get("status") if item.get("status") in ("충족", "보완 필요", "판단 어려움") else "판단 어려움"
        evidence = item.get("evidence")
        if not isinstance(evidence, str) or not evidence.strip() or _squash(evidence.strip('"“”')) not in draft_key:
            evidence = None
        advice = item.get("advice") if isinstance(item.get("advice"), str) and item.get("advice").strip() else None
        proof = _proof_status(match) if status == "판단 어려움" else None
        if proof:
            status, advice = proof, advice or _PROOF_ADVICE[proof]
        by_name[match] = {"criterion": match, "status": status, "evidence": evidence, "advice": advice}
    # 챗봇이 평가 요소를 하나도 돌려주지 않았으면(가드레일 Fail 고정 응답 등) 채우지 않고 총평만 보여 준다
    rows = (
        [by_name.get(c) or _missing_criterion(c) for c in criteria]
        if by_name
        else []
    )

    fit = None
    qf = data.get("question_fit")
    if has_question and isinstance(qf, dict) and qf.get("status") in ("충족", "보완 필요"):
        fit = {"status": qf["status"], "advice": qf.get("advice") if isinstance(qf.get("advice"), str) else None}

    summary = data.get("summary")
    if not isinstance(summary, str) or not summary.strip():
        raise ValueError("summary가 없어요")

    total = len(sentences or [])
    vague, seen = [], set()
    for item in data.get("vague") or []:
        if not isinstance(item, dict):
            continue
        no, question = _sentence_no(item.get("no"), total), _text(item.get("question"), 200)
        if no and question and no not in seen:
            seen.add(no)
            vague.append({"no": no, "question": question})
    vague = vague[:3]

    trim, expand = [], []
    if length_state == "over":
        seen = set()
        for item in data.get("trim") or []:
            if not isinstance(item, dict):
                continue
            no = _sentence_no(item.get("no"), total)
            if no and no not in seen:
                seen.add(no)
                trim.append({"no": no, "reason": _text(item.get("reason"), 150)})
        trim = trim[:5]
    if length_state == "under":
        for item in data.get("expand") or []:
            if not isinstance(item, dict):
                continue
            target, advice = _text(item.get("target"), 60), _text(item.get("advice"), 200)
            match = next((c for c in criteria if target and _squash(c) == _squash(target)), None)
            if advice and (match or target == "문항"):
                expand.append({"target": match or "문항", "advice": advice})
        expand = expand[:2]

    plan_check = []
    if has_plan:
        for item in data.get("plan_check") or []:
            if isinstance(item, dict) and item.get("status") in ("있음", "약함", "없음") and _text(item.get("step"), 40):
                plan_check.append({"step": _text(item.get("step"), 40), "status": item["status"], "advice": _text(item.get("advice"), 200)})
        plan_check = plan_check[:5]

    cross_check = []
    if essay_indexes and len(essay_indexes) > 1:
        for item in data.get("cross_check") or []:
            if not isinstance(item, dict) or item.get("type") not in ("중복", "불일치", "빠짐"):
                continue
            idx = sorted({i for i in (item.get("essays") or []) if isinstance(i, int) and i in essay_indexes})
            detail = _text(item.get("detail"), 200)
            if idx and detail:
                cross_check.append({"type": item["type"], "essays": idx, "detail": detail})
        cross_check = cross_check[:4]

    return {
        "summary": summary.strip(), "question_fit": fit, "criteria": rows,
        "vague": vague, "trim": trim, "expand": expand, "plan_check": plan_check, "cross_check": cross_check,
    }


# ---------- 엔드포인트 ----------

@router.post("/review", response_model=ReviewResponse)
def review(body: ReviewRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> ReviewResponse:
    """초안을 공고 평가 요소별로 점검한다. 고쳐 쓴 문장은 돌려주지 않는다.

    v2: 막연한 문장 구체화 질문, 분량 맞추기(줄일 후보 문장·더 보여 줄 곳), 글의 구성대로 썼는지, 여러 문항 사이 중복·불일치.
    """
    draft = normalize(body.draft)
    if len(draft) < 30:
        raise HTTPException(status_code=422, detail="초안을 30자 이상 붙여 넣어 주세요.")
    scholarship, essays, essay_index = _load(body.scholarship_id, body.essay_index)
    essay = essays[essay_index] if essay_index is not None else None

    # 분량: 공고 데이터가 먼저, 없으면 학생이 양식에서 보고 넣은 값
    limit_text, limit_source = (essay.limit, "공고") if essay and essay.limit else (None, None)
    if not limit_text and body.limit_override and body.limit_override.strip():
        limit_text, limit_source = body.limit_override.strip(), "직접 입력"
    limit: Limit | None = parse_limit(limit_text)
    count = count_text(draft)
    status = limit_status(count, limit)
    sentences = split_sentences(draft)

    count_line = f"공백 포함 {count.chars_with_spaces}자 · 공백 제외 {count.chars_without_spaces}자 · {count.bytes_cp949}바이트"
    if limit is not None:
        unit_word = "바이트" if limit.unit == "bytes" else "자"
        current = measure(count, limit)
        if status == "over":
            count_line += f" · 분량 {limit_text}: {current - limit.max_chars}{unit_word} 넘침"
        elif status == "under":
            count_line += f" · 분량 {limit_text}: {limit.min_chars - current}{unit_word} 모자람"
        else:
            count_line += f" · 분량 {limit_text}: 맞음"

    # 여러 문항 함께 점검 (F): 지금 문항이 아닌, 이 공고에 있는 문항만
    others = []
    for other in body.other_answers:
        text = normalize(other.draft)
        if other.essay_index != essay_index and other.essay_index < len(essays) and text and all(o[0] != other.essay_index for o in others):
            others.append((other.essay_index, essays[other.essay_index], text))

    dday = read_dday(scholarship.id)
    context = build_application_context(scholarship, essay_index, dday.school, dday.foundation)
    messages = build_review_messages(
        context, draft, count_line,
        sentences=sentences,
        plan=normalize(body.plan) if body.plan and body.plan.strip() else None,
        essay_index=essay_index,
        others=others,
    )
    request_id, result = _call(client, get_settings().snowchat_feedback_chatbot_id, "feedback_review", scholarship.id, messages)

    essay_indexes = ({essay_index} | {o[0] for o in others}) if essay_index is not None else set()
    try:
        parsed = parse_review(
            result.content, evaluation_criteria(scholarship), draft, essay is not None,
            sentences=sentences, length_state=status, has_plan=bool(body.plan and body.plan.strip()),
            essay_indexes=essay_indexes,
        )
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail="AI 점검 결과를 읽지 못했어요. 잠시 후 다시 시도해 주세요.") from exc

    def sentence_len(no: int) -> int:
        return measure(count_text(sentences[no - 1]), limit) if limit else count_text(sentences[no - 1]).chars_with_spaces

    vague = [{"sentence": sentences[v["no"] - 1], "chars": sentence_len(v["no"]), "question": v["question"]} for v in parsed.pop("vague")]
    trim_rows, expand = parsed.pop("trim"), parsed.pop("expand")
    length_fix = None
    if limit is not None and status in ("over", "under"):
        after = None
        if trim_rows:
            after = length_after_removing(draft, sentences, {t["no"] for t in trim_rows}, limit)
        after_status = None
        if after is not None:
            after_status = "over" if limit.max_chars is not None and after > limit.max_chars else (
                "under" if limit.min_chars is not None and after < limit.min_chars else "ok")
        length_fix = LengthFix(
            status=status,
            current=measure(count, limit),
            target=limit.max_chars if status == "over" else limit.min_chars,
            unit=limit.unit,
            trim=[TrimCandidate(sentence=sentences[t["no"] - 1], chars=sentence_len(t["no"]), reason=t["reason"]) for t in trim_rows],
            after_trim=after,
            after_trim_status=after_status,
            expand=[ExpandHint(**e) for e in expand],
        )

    return ReviewResponse(
        request_id=request_id,
        scholarship_id=scholarship.id,
        essay_index=essay_index,
        count=TextCountInfo(
            chars_with_spaces=count.chars_with_spaces,
            chars_without_spaces=count.chars_without_spaces,
            bytes_cp949=count.bytes_cp949,
            limit=limit_text,
            limit_source=limit_source if limit is not None else None,
            limit_unit=limit.unit if limit is not None else None,
            limit_status=status,
        ),
        vague=vague,
        length_fix=length_fix,
        credits=result.credits,
        elapsed_ms=result.elapsed_ms,
        **parsed,
    )


@router.post("/coach", response_model=CoachResponse)
def coach(body: CoachRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> CoachResponse:
    """깔때기 질문으로 학생의 소재를 끌어내고, 끝에 학생 답을 인용한 소재 메모와 글의 구성을 제안한다.

    경험 목록을 붙여 넣으면 그 안에서 문항·평가 요소에 맞는 경험을 먼저 추천한다.
    """
    message = body.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="메시지를 입력해 주세요.")
    whole = body.scope == "all"
    scholarship, essays, essay_index = _load(body.scholarship_id, None if whole else body.essay_index, default_first=not whole)
    dday = read_dday(scholarship.id)
    context = build_application_context(scholarship, essay_index, dday.school, dday.foundation)
    messages = build_coach_messages(
        context, message, body.history, body.experiences,
        scope=body.scope, essay_count=len(essays),
        carry_over=None if whole else body.carry_over,
    )
    request_id, result = _call(client, get_settings().snowchat_coach_chatbot_id, "feedback_coach", scholarship.id, messages)
    return CoachResponse(request_id=request_id, answer=result.content, credits=result.credits, elapsed_ms=result.elapsed_ms)


@router.post("/experiences/convert", response_model=ExperienceFileResponse)
async def convert_experiences(file: UploadFile = File(...)) -> ExperienceFileResponse:
    """경험 목록 파일을 텍스트로 바꾼다. AI를 부르지 않고, 파일은 저장하지 않는다.

    결과는 화면의 경험 목록 입력칸에 채워지고, 학생이 확인한 뒤 /feedback/coach의 experiences로 보낸다.
    """
    data = await file.read(MAX_FILE_BYTES + 1)
    try:
        result = convert_experience_file(file.filename or "", data, MAX_EXPERIENCES_CHARS)
    except ExperienceFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return ExperienceFileResponse(text=result.text, truncated=result.truncated, kind=result.kind)
