"""/chat

POST /chat/counsel: 결과 상세의 "AI에게 자세히 묻기" → SNOWCHAT 상담 챗봇 (공고 1건)
POST /chat/overview: 맞춤 목록·캘린더의 챗봇 버튼 → SNOWCHAT 목록 상담 챗봇 (내 장학금 전체)
- 서버가 판정을 다시 계산해서 맥락 블록을 만든다 (프론트가 보낸 판정은 받지 않음)
- 챗봇은 설명만 한다. 응답의 판정(status·label·counts·changed)은 코드 판정 결과 그대로다
- 학생이 알려 준 값(supplements, 지금은 전체 평점)은 코드가 질문에서 꺼내 검증하고, 포털 값이 빈 칸만 채워 다시 판정한다
- 대화 기록과 보충값은 프론트가 보관하고 매 요청에 보낸다. 서버는 저장하지 않는다

담당: ③ SNOWCHAT
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.models import ConditionReason, JudgeStatus
from app.routers.judge import read_dday
from app.services.dates import now_kst
from app.services.judge import judge
from app.services.listing import build_list
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import get_scholarship, load_scholarships
from app.services.supplements import ParsedGpa, Supplements, apply_supplements, describe, merge, parse_gpa
from app.snowchat.client import ChatCompletion, SnowchatClient, SnowchatError, get_settings, get_snowchat_client
from app.snowchat.logs import log_llm_call, new_request_id
from app.snowchat.messages import (
    build_context,
    build_counsel_messages,
    build_overview_context,
    overview_label,
    overview_prep,
)

router = APIRouter(prefix="/chat", tags=["chat"])

# SnowchatError.kind → 프론트에 돌려줄 HTTP 상태와 안내 문구
# 503: AI 없이 조건별 설명으로 대신 / 502·504·429: 다시 시도 / 400: 질문을 바꿔 다시
ERROR_RESPONSES: dict[str, tuple[int, str]] = {
    "not_configured": (503, "AI 상담이 아직 준비되지 않았어요. 판정 결과는 화면의 조건별 설명을 참고해 주세요."),
    "no_credits": (503, "AI 상담을 지금은 이용할 수 없어요. 판정 결과는 화면의 조건별 설명을 참고해 주세요."),
    "maintenance": (503, "AI 서버가 점검 중이에요. 판정 결과는 화면의 조건별 설명을 참고해 주세요."),
    "rejected": (400, "이 질문에는 답할 수 없어요. 개인정보를 빼거나 표현을 바꿔 다시 질문해 주세요."),
    "rate_limited": (429, "지금 질문이 많이 몰려 있어요. 잠시 후 다시 시도해 주세요."),
    "timeout": (504, "AI 응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요."),
    "network": (502, "AI 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."),
    "upstream": (502, "AI 응답을 받지 못했어요. 잠시 후 다시 시도해 주세요."),
    "bad_response": (502, "AI 응답을 읽지 못했어요. 잠시 후 다시 시도해 주세요."),
}


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatInput(BaseModel):
    """두 상담이 함께 쓰는 입력 (길이·개수 제한, 허용한 보충값만)."""

    student_id: str
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40, description="이전 대화 (오래된 것부터)")
    supplements: Supplements | None = Field(
        default=None, description="이전 응답에서 받은 보충값 그대로. 서버는 저장하지 않으므로 매번 보낸다",
    )


class CounselRequest(ChatInput):
    scholarship_id: str


class OverviewRequest(ChatInput):
    entry: Literal["list", "calendar"] = Field(default="list", description="챗봇을 연 화면: 맞춤 목록 / 캘린더")


class CounselResponse(BaseModel):
    request_id: str
    answer: str
    status: JudgeStatus            # 코드 판정 그대로 (챗봇이 바꾸지 않음). 보충값이 있으면 반영한 결과
    label: str
    missing_fields: list[str]
    reasons: list[ConditionReason] = Field(default_factory=list)
    supplements: Supplements = Field(default_factory=Supplements, description="다음 요청에 그대로 보낼 보충값")
    credits: float | None = None
    elapsed_ms: int


class ChangedItem(BaseModel):
    scholarship_id: str
    name: str
    before: str = Field(description="보충값 반영 전 판정 (예: 확인 필요)")
    after: str = Field(description="반영 후 판정 (예: 확인 필요 · 내 조건 충족)")


class OverviewResponse(BaseModel):
    request_id: str
    answer: str
    counts: dict[JudgeStatus, int] = Field(description="마감 전 공고의 판정별 개수 (보충값 반영). 맥락 블록 [내 판정 요약]과 같음")
    changed: list[ChangedItem] = Field(description="보충값으로 판정이 바뀐 공고. 맥락 블록 [알려 준 값으로 바뀐 장학금]과 같음")
    supplements: Supplements = Field(default_factory=Supplements, description="다음 요청에 그대로 보낼 보충값")
    credits: float | None = None
    elapsed_ms: int


def _question(body: ChatInput) -> str:
    question = body.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="질문을 입력해 주세요.")
    return question


def _student(student_id: str):
    try:
        student = get_student(student_id)
    except StudentDataError as exc:
        raise HTTPException(status_code=500, detail="가상 학생 데이터가 올바르지 않습니다.") from exc
    if student is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    return student


def _supplements(body: ChatInput, question: str) -> tuple[Supplements, ParsedGpa | None]:
    """이전 보충값 + 이번 질문에서 꺼낸 평점. 바로 앞 챗봇 답이 평점을 물었으면 숫자만 답해도 평점으로 본다."""
    last_bot = next((t.content for t in reversed(body.history) if t.role == "assistant"), "")
    parsed = parse_gpa(question, asked="평점" in last_bot)
    return merge(body.supplements, parsed), parsed


def _call_bot(client: SnowchatClient, bot_id: str, messages: list[dict[str, str]], log: dict) -> ChatCompletion:
    log = {**log, "bot_id": bot_id, "turns": len(messages), "input_chars": sum(len(m["content"]) for m in messages)}
    try:
        result = client.chat(bot_id, messages)
    except SnowchatError as exc:
        log_llm_call(**log, output_chars=0, credits=None, elapsed_ms=None, http_status=exc.http_status, error=exc.kind)
        status_code, detail = ERROR_RESPONSES.get(exc.kind, (502, "AI 응답을 받지 못했어요."))
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        raise HTTPException(status_code=status_code, detail=detail, headers=headers) from exc
    log_llm_call(
        **log, output_chars=len(result.content), credits=result.credits,
        elapsed_ms=result.elapsed_ms, http_status=result.http_status, finish_reason=result.finish_reason,
    )
    return result


@router.post("/counsel", response_model=CounselResponse)
def counsel(body: CounselRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> CounselResponse:
    """학생 질문에 판정 근거를 설명한다 (판정은 코드, 설명은 SNOWCHAT 상담 챗봇)."""
    question = _question(body)
    student = _student(body.student_id)  # 404·500은 /judge와 같게
    scholarship = get_scholarship(body.scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    supplements, parsed = _supplements(body, question)
    student, applied = apply_supplements(student, supplements)
    result = judge(student, scholarship, student_id=body.student_id)
    dday = read_dday(body.scholarship_id)
    context = build_context(result, dday.school, dday.foundation, scholarship)
    supplied = describe(applied, parsed)
    if supplied:  # 보충값이 없으면 맥락 블록은 전과 같다
        context += "\n[학생이 알려 준 값] " + ", ".join(supplied)
    messages = build_counsel_messages(context, question, body.history)

    request_id = new_request_id()
    log = dict(request_id=request_id, feature="counsel", scholarship_id=body.scholarship_id, status=result.status)
    reply = _call_bot(client, get_settings().snowchat_counsel_chatbot_id, messages, log)
    return CounselResponse(
        request_id=request_id,
        answer=reply.content,
        status=result.status,
        label=result.label,
        missing_fields=result.missing_fields,
        reasons=result.reasons,
        supplements=supplements,
        credits=reply.credits,
        elapsed_ms=reply.elapsed_ms,
    )


@router.post("/overview", response_model=OverviewResponse)
def overview(body: OverviewRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> OverviewResponse:
    """맞춤 목록·캘린더에서 내 장학금 전체를 상담한다 (목록·판정은 코드, 설명은 SNOWCHAT 목록 상담 챗봇)."""
    question = _question(body)
    bot_id = get_settings().snowchat_list_chatbot_id
    if not bot_id:
        status_code, detail = ERROR_RESPONSES["not_configured"]
        raise HTTPException(status_code=status_code, detail=detail)
    student = _student(body.student_id)
    supplements, parsed = _supplements(body, question)
    updated, applied = apply_supplements(student, supplements)

    loaded = load_scholarships()
    before = build_list(student, body.student_id, loaded.items, warnings=loaded.warnings)
    after = build_list(updated, body.student_id, loaded.items, warnings=loaded.warnings) if applied else before
    previous = {i.scholarship_id: overview_label(i) for i in before.items}
    changed = [
        ChangedItem(scholarship_id=i.scholarship_id, name=i.name, before=previous[i.scholarship_id], after=overview_label(i))
        for i in after.items
        if not i.closed and previous.get(i.scholarship_id, overview_label(i)) != overview_label(i)
    ]
    counts: dict[JudgeStatus, int] = {}
    for item in after.items:
        if not item.closed:
            counts[item.status] = counts.get(item.status, 0) + 1

    context = build_overview_context(
        after.items,
        today=now_kst().date().isoformat(),
        scope="캘린더" if body.entry == "calendar" else "맞춤 목록",
        supplied=describe(applied, parsed),
        changed=[f"{c.name} | {c.scholarship_id} | {c.before} → {c.after}" for c in changed],
        prep={s.id: overview_prep(s) for s in loaded.items},
    )
    messages = build_counsel_messages(context, question, body.history)

    request_id = new_request_id()
    log = dict(request_id=request_id, feature="overview", scholarship_id=None, status=None)
    reply = _call_bot(client, bot_id, messages, log)
    return OverviewResponse(
        request_id=request_id,
        answer=reply.content,
        counts=counts,
        changed=changed,
        supplements=supplements,
        credits=reply.credits,
        elapsed_ms=reply.elapsed_ms,
    )
