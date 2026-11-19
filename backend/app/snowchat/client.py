"""Studio 챗봇 API 호출, 대화 기록 관리

- POST {base_url}/chatbots/{bot_id}/chat/completions/ (Bearer 키)
- 서버(SNOWCHAT)는 대화를 저장하지 않는다. 이전 대화는 프론트가 보관하고 요청마다 보낸다.
- 재시도: 502·503·504와 연결 오류만 1번. 시간 초과는 기다림이 두 배가 되므로 재시도하지 않는다.
  401·403·404·400은 설정 문제라 재시도하지 않는다.
- 키는 로그·오류 메시지에 절대 넣지 않는다.

환경변수 (레포 루트 .env 또는 실제 환경변수)
- SNOWCHAT_API_KEY            필수
- SNOWCHAT_BASE_URL           기본 https://factchat-cloud.mindlogic.ai/v1/gateway
- SNOWCHAT_COUNSEL_CHATBOT_ID 기본 58345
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
RETRY_STATUS = {502, 503, 504}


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
    snowchat_timeout_seconds: float = 30.0


@lru_cache
def get_settings() -> SnowchatSettings:
    return SnowchatSettings()


class SnowchatError(Exception):
    """kind: not_configured / timeout / network / upstream / bad_response"""

    def __init__(self, kind: str, message: str, http_status: int | None = None) -> None:
        super().__init__(message)
        self.kind = kind
        self.http_status = http_status


@dataclass(frozen=True)
class ChatCompletion:
    content: str
    credits: float | None
    elapsed_ms: int
    http_status: int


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
            raise SnowchatError("upstream", f"챗봇 API 오류 (HTTP {response.status_code})", response.status_code)
        try:
            data = response.json()
            content = data["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise SnowchatError("bad_response", "챗봇 응답 형식을 읽지 못했어요.", response.status_code) from exc
        if not isinstance(content, str) or not content.strip():
            raise SnowchatError("bad_response", "챗봇 응답이 비어 있어요.", response.status_code)
        credits = data.get("credits")
        return ChatCompletion(
            content=content,
            credits=float(credits) if isinstance(credits, (int, float)) else None,
            elapsed_ms=elapsed_ms,
            http_status=response.status_code,
        )


def get_snowchat_client() -> SnowchatClient:
    """FastAPI 의존성. 테스트에서는 app.dependency_overrides로 바꾼다."""
    return SnowchatClient.from_settings(get_settings())
