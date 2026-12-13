"""/chat

POST /chat/counsel: 결과 상세의 "AI에게 자세히 묻기" → SNOWCHAT 상담 챗봇 (공고 1건)
POST /chat/overview: 맞춤 목록·캘린더의 챗봇 버튼 → SNOWCHAT 목록 상담 챗봇 (내 장학금 전체)
- 서버가 판정을 다시 계산해서 맥락 블록을 만든다 (프론트가 보낸 판정은 받지 않음)
- 챗봇은 설명만 한다. 응답의 판정(status·label·counts)은 코드 판정 결과 그대로다
- 채팅에 적은 숫자로 다시 판정하지 않는다. 포털 값(평점 등)은 포털 것 그대로, 학생이 넣는 칸(소득구간 등)은
  내 장학 프로필 「SSA에서 직접 입력하는 정보」에서 저장해야 판정에 반영된다. 챗봇은 그 화면으로 안내만 한다
- 대화 기록은 프론트가 보관하고 매 요청에 보낸다. 서버는 저장하지 않는다

담당: ③ SNOWCHAT
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.models import ConditionReason, JudgeStatus
from app.routers.judge import read_dday
from app.services.dates import now_kst
from app.services.documents import load_issuers
from app.services.condition_checks import checks_for
from app.services.judge import judge
from app.services.listing import build_list
from app.services.mock_portal import StudentDataError, get_student
from app.services.scholarships import get_scholarship, load_scholarships
from app.services.guards import ai_guard
from app.snowchat.client import ChatCompletion, SnowchatClient, SnowchatError, get_settings, get_snowchat_client
from app.snowchat.logs import log_llm_call, new_request_id
from app.snowchat.messages import (
    build_context,
    build_counsel_messages,
    MAX_SUGGESTIONS,
    build_overview_context,
    extra_note_lines,
    manual_groups,
    overview_prep,
    overview_profile_fields,
    parse_check_tags,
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
    """두 상담이 함께 쓰는 입력 (길이·개수 제한)."""

    student_id: str
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40, description="이전 대화 (오래된 것부터)")


class CounselRequest(ChatInput):
    scholarship_id: str


class OverviewRequest(ChatInput):
    entry: Literal["list", "calendar"] = Field(default="list", description="챗봇을 연 화면: 맞춤 목록 / 캘린더")


class CounselResponse(BaseModel):
    request_id: str
    answer: str
    status: JudgeStatus            # 코드 판정 그대로 (챗봇이 바꾸지 않음)
    label: str
    missing_fields: list[str]
    reasons: list[ConditionReason] = Field(default_factory=list)
    credits: float | None = None
    elapsed_ms: int


class CheckSuggestion(BaseModel):
    """목록 상담 답 아래에 띄울 확인 버튼 하나. 누르면 keys마다 PUT /judge/checks를 보낸다."""

    scholarship_id: str
    name: str
    text: str = Field(description="조건 문구 (check_items와 같음)")
    type: Literal["required", "exclude"] = Field(description="required: [충족해요][충족하지 않아요] / exclude: [해당하지 않아요][해당해요]")
    keys: list[str] = Field(description="이 버튼으로 함께 확인하는 조건 키 (한 문장에서 나온 조건이 둘 이상이면 여러 개)")


class OverviewResponse(BaseModel):
    request_id: str
    answer: str
    counts: dict[JudgeStatus, int] = Field(description="마감 전 공고의 판정별 개수. 맥락 블록 [내 판정 요약]과 같음")
    profile_fields: list[str] = Field(
        default_factory=list,
        description="확인 전 공고에서 비어 있는 프로필 직접 입력 칸 (많은 순). 맥락 블록 [프로필에서 입력할 정보]와 같음",
    )
    check_suggestions: list[CheckSuggestion] = Field(
        default_factory=list,
        description="챗봇이 답에 붙인 [확인 버튼 공고ID 번호]를 서버가 검증한 결과. 표시는 answer에서 지운다. 지어낸 표시는 버린다",
    )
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


@router.post("/counsel", response_model=CounselResponse, dependencies=[Depends(ai_guard)])
def counsel(body: CounselRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> CounselResponse:
    """학생 질문에 판정 근거를 설명한다 (판정은 코드, 설명은 SNOWCHAT 상담 챗봇)."""
    question = _question(body)
    student = _student(body.student_id)  # 404·500은 /judge와 같게
    scholarship = get_scholarship(body.scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    result = judge(student, scholarship, student_id=body.student_id, checks=checks_for(body.student_id, scholarship.id))
    dday = read_dday(body.scholarship_id)
    context = build_context(result, dday.school, dday.foundation, scholarship, load_issuers().items)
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
        credits=reply.credits,
        elapsed_ms=reply.elapsed_ms,
    )


def _check_suggestions(tags, student, student_id: str, open_items, scholarships) -> list[CheckSuggestion]:
    """[확인 버튼 공고ID 번호]를 실제 직접 확인 조건으로 바꾼다. 목록에 없거나 확인 전이 아닌 공고는 버린다.

    번호가 맞으면 그 조건만, 번호가 없거나 범위 밖이면 그 공고의 직접 확인 조건을 모두 (최대 MAX_SUGGESTIONS).
    """
    items = {i.scholarship_id: i for i in open_items if i.status == "needs_check"}
    by_id = {s.id: s for s in scholarships}
    out: list[CheckSuggestion] = []
    for sid, number in tags:
        if sid not in items or sid not in by_id:
            continue
        result = judge(student, by_id[sid], student_id=student_id, checks=checks_for(student_id, sid))
        groups = manual_groups(result)
        picked = [groups[number - 1]] if number and 1 <= number <= len(groups) else groups
        for text, kind, keys in picked:
            if any(o.scholarship_id == sid and o.text == text for o in out):
                continue
            out.append(CheckSuggestion(scholarship_id=sid, name=items[sid].name, text=text, type=kind, keys=keys))
    return out[:MAX_SUGGESTIONS]


@router.post("/overview", response_model=OverviewResponse, dependencies=[Depends(ai_guard)])
def overview(body: OverviewRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> OverviewResponse:
    """맞춤 목록·캘린더에서 내 장학금 전체를 상담한다 (목록·판정은 코드, 설명은 SNOWCHAT 목록 상담 챗봇)."""
    question = _question(body)
    bot_id = get_settings().snowchat_list_chatbot_id
    if not bot_id:
        status_code, detail = ERROR_RESPONSES["not_configured"]
        raise HTTPException(status_code=status_code, detail=detail)
    student = _student(body.student_id)

    loaded = load_scholarships()
    listing = build_list(student, body.student_id, loaded.items, warnings=loaded.warnings)
    open_items = [i for i in listing.items if not i.closed]
    counts: dict[JudgeStatus, int] = {}
    for item in open_items:
        counts[item.status] = counts.get(item.status, 0) + 1

    context = build_overview_context(
        listing.items,
        today=now_kst().date().isoformat(),
        scope="캘린더" if body.entry == "calendar" else "맞춤 목록",
        prep={s.id: overview_prep(s) for s in loaded.items},
        notes={s.id: lines for s in loaded.items if (lines := extra_note_lines(s))},
    )
    messages = build_counsel_messages(context, question, body.history)

    request_id = new_request_id()
    log = dict(request_id=request_id, feature="overview", scholarship_id=None, status=None)
    reply = _call_bot(client, bot_id, messages, log)
    answer, tags = parse_check_tags(reply.content)
    return OverviewResponse(
        request_id=request_id,
        answer=answer,
        counts=counts,
        profile_fields=[label for label, _ in overview_profile_fields(open_items)],
        check_suggestions=_check_suggestions(tags, student, body.student_id, open_items, loaded.items),
        credits=reply.credits,
        elapsed_ms=reply.elapsed_ms,
    )
