"""SNOWCHAT API Gateway 호출 (공고 추출용)

- OpenAI SDK에서 base_url만 Gateway로 바꿔 호출해요.
- 키: .env의 SNOWCHAT_EXTRACT_API_KEY (각자 본인 계정에서 발급: API Gateway → API 키)
- 모델: .env의 SNOWCHAT_EXTRACT_MODEL, 없으면 claude-haiku-5-5
  (11/24 이미지 읽기 테스트에서 5개 모델 중 가장 싸고 정확했어요. 결과는 노션 개발 일지 [실행 기록])

담당: ②-A 공고 추출 파이프라인
"""
from __future__ import annotations

import json
import time
import urllib.request
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE_URL = "https://factchat-cloud.mindlogic.ai/v1/gateway"
DEFAULT_MODEL = "claude-haiku-5-5"


def _env(name: str) -> str | None:
    env = ROOT / ".env"
    if not env.exists():
        return None
    for line in env.read_text(encoding="utf-8").splitlines():
        if line.startswith(name + "="):
            v = line.split("=", 1)[1].split("#", 1)[0].strip()
            return v or None
    return None


def api_key() -> str:
    key = _env("SNOWCHAT_EXTRACT_API_KEY")
    if not key:
        raise SystemExit(".env에 SNOWCHAT_EXTRACT_API_KEY가 없어요 (.env.example 참고)")
    return key


def model_name() -> str:
    return _env("SNOWCHAT_EXTRACT_MODEL") or DEFAULT_MODEL


def _get(path: str) -> dict:
    req = urllib.request.Request(BASE_URL + path, headers={"Authorization": "Bearer " + api_key()})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def pricing(model: str) -> dict | None:
    """모델 카드의 단가 (USD, per_tokens 기준). 크레딧은 제공사 정가를 원화로 환산해 차감돼요."""
    try:
        return _get(f"/models/{model}/").get("pricing")
    except Exception:
        return None


def credits() -> dict | None:
    """잔액 조회. 실패하면 None (실행은 계속)."""
    try:
        return _get("/credits/")
    except Exception:
        return None


def usd(usage: dict, price: dict | None) -> float | None:
    if not price or price.get("input") is None:
        return None
    per = price.get("per_tokens") or 1_000_000
    return (usage.get("prompt_tokens", 0) * price["input"] + usage.get("completion_tokens", 0) * price["output"]) / per


@dataclass
class Reply:
    text: str
    usage: dict
    seconds: float
    model: str


def chat(content: list[dict], system: str, *, max_tokens: int = 16000, retries: int = 2) -> Reply:
    """content: OpenAI 형식 user 메시지 조각 목록 (text / image_url)."""
    from openai import OpenAI

    client = OpenAI(api_key=api_key(), base_url=BASE_URL)
    model = model_name()
    last: Exception | None = None
    for attempt in range(retries + 1):
        t0 = time.time()
        try:
            r = client.chat.completions.create(
                model=model,
                max_tokens=max_tokens,
                temperature=0,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": content}],
            )
            u = r.usage.model_dump() if r.usage else {}
            return Reply(r.choices[0].message.content or "", u, round(time.time() - t0, 1), model)
        except Exception as e:  # 429·502 등은 잠깐 쉬고 다시
            last = e
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"Gateway 호출 실패: {type(last).__name__}: {str(last)[:300]}")


def parse_json(text: str) -> dict:
    """모델 답에서 JSON 객체만 꺼내요 (```json 울타리, 앞뒤 설명 무시)."""
    s = text.strip()
    if "```" in s:
        parts = s.split("```")
        s = max((p.removeprefix("json").strip() for p in parts), key=len)
    start, end = s.find("{"), s.rfind("}")
    if start < 0 or end < 0:
        raise ValueError("JSON 객체를 찾지 못했어요")
    return json.loads(s[start : end + 1])
