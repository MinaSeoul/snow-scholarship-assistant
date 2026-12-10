"""Studio 챗봇 API 호출, 대화 기록 관리

- POST {base_url}/chatbots/{bot_id}/chat/completions/ (Bearer 키)
- 서버(SNOWCHAT)는 대화를 저장하지 않는다. 이전 대화는 프론트가 보관하고 요청마다 보낸다.
- 오류 처리는 SNOWCHAT 공식 문서를 따른다.
  (API로 챗봇 호출: https://docs.mindlogic.ai/docs/sookmyung/baze/product/api-access
   에러 가이드: https://docs.mindlogic.ai/docs/sookmyung/api-gateway/reference/errors)
  - 502: 텍스트·파일 없이 업스트림이 실패함 → 1번 재시도. 연결 오류도 1번 재시도.
  - 400: 콘텐츠 안전 필터 거부(또는 Super Agent 챗봇) → 같은 질문은 다시 보내도 거부되므로 재시도하지 않음 (kind=rejected)
  - 402: 크레딧 소진 → 재시도하지 않음 (kind=no_credits)
  - 429: 속도 제한(챗봇 채팅은 회원당 분당 30건) → Retry-After를 그대로 넘김 (kind=rate_limited)
  - 503: 점검 중 → 바로 재시도해도 소용없음 (kind=maintenance)
  - 401·403·404 등: 키·챗봇 설정 문제 → 재시도하지 않음 (kind=upstream)
  - 시간 초과: 기다림이 두 배가 되므로 재시도하지 않음 (kind=timeout)
- 200이어도 중간에 실패한 부분 응답일 수 있다 → finish_reason을 돌려주고 로그에 남긴다.
- 키는 로그·오류 메시지에 절대 넣지 않는다.

환경변수 (레포 루트 .env 또는 실제 환경변수)
- SNOWCHAT_API_KEY            필수
- SNOWCHAT_BASE_URL           기본 https://factchat-cloud.mindlogic.ai/v1/gateway
- SNOWCHAT_COUNSEL_CHATBOT_ID 기본 58345
- SNOWCHAT_FEEDBACK_CHATBOT_ID 지원서 초안 점검 챗봇 (없으면 /feedback/review가 503)
- SNOWCHAT_COACH_CHATBOT_ID   지원서 소재 찾기 챗봇 (없으면 /feedback/coach가 503)
- SNOWCHAT_DRAFT_CHATBOT_ID   지원서 초안 작성 챗봇 (없으면 /feedback/draft가 503)
- SNOWCHAT_DRAFT_API_KEY      선택. 초안 챗봇만 다른 계정의 키로 부를 때 (비우면 SNOWCHAT_API_KEY)
- SNOWCHAT_TIMEOUT_SECONDS    기본 30

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import httpx
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_BASE_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway"
RETRY_STATUS = {502}
# HTTP 상태 → SnowchatError.kind (여기에 없는 200 외 상태는 upstream)
STATUS_KINDS = {400: "rejected", 402: "no_credits", 429: "rate_limited", 503: "maintenance"}


class SnowchatSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", REPO_ROOT / "backend" / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",  # .env의 다른 키(DATABASE_URL 등)는 무시
        env_ignore_empty=True,  # .env.example을 복사해 빈 값(SNOWCHAT_COUNSEL_CHATBOT_ID=)이면 기본값 사용
    )

    snowchat_api_key: str | None = None
    snowchat_base_url: str = DEFAULT_BASE_URL
    snowchat_counsel_chatbot_id: str = "58345"
    snowchat_list_chatbot_id: str | None = None  # 목록 상담 챗봇 (맞춤 목록·캘린더, studio/counsel/overview_agent.md)
    snowchat_feedback_chatbot_id: str | None = None  # 지원서 초안 점검 챗봇 (Agent 출력 텍스트, 프롬프트가 JSON 형식 지시)
    snowchat_coach_chatbot_id: str | None = None  # 지원서 소재 찾기 챗봇 (Agent 출력 텍스트, 멀티턴)
    snowchat_draft_chatbot_id: str | None = None  # 지원서 초안 작성 챗봇 (Agent 출력 텍스트, 프롬프트가 JSON 형식 지시)
    snowchat_draft_api_key: str | None = None  # 초안 챗봇이 SNOWCHAT_API_KEY 계정과 다른 계정에 있을 때만 (없으면 SNOWCHAT_API_KEY 사용)
    snowchat_extract_api_key: str | None = None
    snowchat_extract_model: str = "claude-haiku-5-5"
    snowchat_timeout_seconds: float = 30.0


@lru_cache
def get_settings() -> SnowchatSettings:
    return SnowchatSettings()


class SnowchatError(Exception):
    """kind: not_configured / timeout / network / upstream / bad_response /
    rejected / no_credits / rate_limited / maintenance"""

    def __init__(
        self, kind: str, message: str, http_status: int | None = None, retry_after: int | None = None
    ) -> None:
        super().__init__(message)
        self.kind = kind
        self.http_status = http_status
        self.retry_after = retry_after  # rate_limited일 때 기다릴 초 (Retry-After 헤더)


@dataclass(frozen=True)
class ChatCompletion:
    content: str
    credits: float | None
    elapsed_ms: int
    http_status: int
    finish_reason: str | None = None  # "stop"이 아니면 중간에 끊긴 부분 응답일 수 있음


def _retry_after_seconds(response: httpx.Response) -> int | None:
    value = response.headers.get("Retry-After")
    try:
        return max(0, int(float(value))) if value is not None else None
    except ValueError:
        return None


class SnowchatClient:
    def __init__(
        self,
        api_key: str | None,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 30.0,
        retry_delay: float = 1.0,
        transport: httpx.BaseTransport | None = None,  # 테스트에서 MockTransport 주입
    ) -> None:
        self._api_key = api_key
        self._base_url = (base_url or DEFAULT_BASE_URL).rstrip("/")
        self._timeout = timeout
        self._retry_delay = retry_delay
        self._transport = transport

    @classmethod
    def from_settings(cls, settings: SnowchatSettings) -> SnowchatClient:
        return cls(settings.snowchat_api_key, settings.snowchat_base_url, settings.snowchat_timeout_seconds)

    def chat(self, bot_id: str, messages: list[dict[str, str]]) -> ChatCompletion:
        if not self._api_key:
            raise SnowchatError("not_configured", "SNOWCHAT_API_KEY가 설정되지 않았어요.")
        url = f"{self._base_url}/chatbots/{bot_id}/chat/completions/"
        headers = {"Authorization": f"Bearer {self._api_key}"}
        started = time.perf_counter()
        with httpx.Client(headers=headers, timeout=self._timeout, transport=self._transport) as client:
            for attempt in (1, 2):
                try:
                    response = client.post(url, json={"messages": messages})
                except httpx.TimeoutException as exc:
                    raise SnowchatError("timeout", "챗봇 응답 시간이 초과됐어요.") from exc
                except httpx.TransportError as exc:
                    if attempt == 1:
                        time.sleep(self._retry_delay)
                        continue
                    raise SnowchatError("network", "챗봇 서버에 연결하지 못했어요.") from exc
                if response.status_code in RETRY_STATUS and attempt == 1:
                    time.sleep(self._retry_delay)
                    continue
                break
        elapsed_ms = round((time.perf_counter() - started) * 1000)

        if response.status_code != 200:
            status = response.status_code
            raise SnowchatError(
                STATUS_KINDS.get(status, "upstream"),
                f"챗봇 API 오류 (HTTP {status})",
                status,
                retry_after=_retry_after_seconds(response) if status == 429 else None,
            )
        try:
            data = response.json()
            choice = data["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise SnowchatError("bad_response", "챗봇 응답 형식을 읽지 못했어요.", response.status_code) from exc
        if not isinstance(content, str) or not content.strip():
            raise SnowchatError("bad_response", "챗봇 응답이 비어 있어요.", response.status_code)
        credits = data.get("credits")
        finish_reason = choice.get("finish_reason") if isinstance(choice, dict) else None
        return ChatCompletion(
            content=content,
            credits=float(credits) if isinstance(credits, (int, float)) else None,
            elapsed_ms=elapsed_ms,
            http_status=response.status_code,
            finish_reason=finish_reason if isinstance(finish_reason, str) else None,
        )


def get_snowchat_client() -> SnowchatClient:
    """FastAPI 의존성. 테스트에서는 app.dependency_overrides로 바꾼다."""
    return SnowchatClient.from_settings(get_settings())
