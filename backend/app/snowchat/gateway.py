from __future__ import annotations

import json
import time

import httpx

from app.snowchat.client import DEFAULT_BASE_URL, RETRY_STATUS, STATUS_KINDS, SnowchatError, SnowchatSettings, get_settings

TIMEOUT_SECONDS = 85.0


class GatewayClient:
    def __init__(
        self, api_key: str | None, model: str, base_url: str, timeout: float = TIMEOUT_SECONDS,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self.model = model
        self._url = f"{(base_url or DEFAULT_BASE_URL).rstrip('/')}/chat/completions"
        self._timeout = timeout
        self._transport = transport

    @classmethod
    def from_settings(cls, s: SnowchatSettings) -> GatewayClient:
        return cls(s.snowchat_extract_api_key or s.snowchat_api_key, s.snowchat_extract_model or "claude-haiku-5-5", s.snowchat_base_url)

    def chat(self, system: str, content: list[dict], max_tokens: int, timeout: float = 0) -> str:
        if not self._api_key:
            raise SnowchatError("not_configured", "SNOWCHAT_EXTRACT_API_KEY가 없어요")
        body = {
            "model": self.model, "max_tokens": max_tokens, "temperature": 0,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
        }
        started = time.monotonic()
        for attempt in range(2):
            try:
                with httpx.Client(timeout=max(1.0, (timeout or self._timeout) - (time.monotonic() - started)), transport=self._transport) as http:
                    res = http.post(self._url, json=body, headers={"Authorization": f"Bearer {self._api_key}"})
            except httpx.TimeoutException as exc:
                raise SnowchatError("timeout", "추출 시간 초과") from exc
            except httpx.HTTPError as exc:
                raise SnowchatError("network", f"연결 실패: {type(exc).__name__}") from exc
            if res.status_code in RETRY_STATUS and attempt == 0:
                continue
            break
        if res.status_code != 200:
            raise SnowchatError(STATUS_KINDS.get(res.status_code, "upstream"), f"Gateway {res.status_code}", res.status_code)
        try:
            choice = res.json()["choices"][0]
            text = choice["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise SnowchatError("bad_response", "응답 형식이 달라요") from exc
        if choice.get("finish_reason") == "length":
            raise SnowchatError("bad_response", "답이 길어 중간에 끊겼어요")
        return text


def parse_json(text: str) -> dict:
    start, end = text.find("{"), text.rfind("}")
    try:
        data = json.loads(text[start:end + 1])
    except ValueError as exc:
        raise SnowchatError("bad_response", "JSON을 읽지 못했어요") from exc
    if not isinstance(data, dict):
        raise SnowchatError("bad_response", "JSON 객체가 아니에요")
    return data


def get_gateway_client() -> GatewayClient:
    return GatewayClient.from_settings(get_settings())
