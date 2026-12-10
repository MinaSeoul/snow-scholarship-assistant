"""/chat

POST /chat/counsel: 결과 상세의 "AI에게 자세히 묻기" → SNOWCHAT 상담 챗봇
- 서버가 /judge를 다시 계산해서 맥락 블록을 만든다 (프론트가 보낸 판정은 받지 않음)
- 챗봇은 설명만 한다. 응답의 status·label·missing_fields는 코드 판정 결과 그대로다
- 대화 기록은 프론트가 보관하고 history로 보낸다. 서버는 저장하지 않는다

담당: ③ SNOWCHAT
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.models import JudgeStatus
from app.routers.judge import read_dday, read_judge
from app.services.scholarships import get_scholarship
from app.snowchat.client import SnowchatClient, SnowchatError, get_settings, get_snowchat_client
from app.snowchat.logs import log_llm_call, new_request_id
from app.snowchat.messages import build_context, build_counsel_messages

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


class CounselRequest(BaseModel):
    student_id: str
    scholarship_id: str
    question: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40, description="이전 대화 (오래된 것부터)")


class CounselResponse(BaseModel):
    request_id: str
    answer: str
    status: JudgeStatus            # 코드 판정 그대로 (챗봇이 바꾸지 않음)
    label: str
    missing_fields: list[str]
    credits: float | None = None
    elapsed_ms: int


@router.post("/counsel", response_model=CounselResponse)
def counsel(body: CounselRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> CounselResponse:
    """학생 질문에 판정 근거를 설명한다 (판정은 코드, 설명은 SNOWCHAT 상담 챗봇)."""
    question = body.question.strip()
    if not question:
        raise HTTPException(status_code=422, detail="질문을 입력해 주세요.")

    judge = read_judge(body.student_id, body.scholarship_id)  # 404·500은 /judge와 같게
    dday = read_dday(body.scholarship_id)
    context = build_context(judge, dday.school, dday.foundation, get_scholarship(body.scholarship_id))
    messages = build_counsel_messages(context, question, body.history)

    bot_id = get_settings().snowchat_counsel_chatbot_id
    request_id = new_request_id()
    log = dict(
        request_id=request_id, feature="counsel", bot_id=bot_id, scholarship_id=body.scholarship_id,
        status=judge.status, turns=len(messages), input_chars=sum(len(m["content"]) for m in messages),
    )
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
    return CounselResponse(
        request_id=request_id,
        answer=result.content,
        status=judge.status,
        label=judge.label,
        missing_fields=judge.missing_fields,
        credits=result.credits,
        elapsed_ms=result.elapsed_ms,
    )
