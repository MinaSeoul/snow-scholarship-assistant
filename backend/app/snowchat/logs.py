"""llm_logs 기록 (기능, 크레딧, 응답 시간). 질문·지원서 내용은 남기지 않음

한 번 호출 = JSON 한 줄. 표준 출력(로컬 터미널, Render 로그)에 남긴다.
SSA_LLM_LOG_PATH를 지정하면 그 파일에도 한 줄씩 덧붙인다 (모델별 크레딧 측정용).
DB의 llm_logs 테이블은 나중에 이 형식 그대로 옮긴다.

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import json
import logging
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))

logger = logging.getLogger("ssa.llm")
if not logger.handlers:
    _handler = logging.StreamHandler(sys.stdout)
    _handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False


def new_request_id() -> str:
    return uuid.uuid4().hex[:12]


def log_llm_call(
    *,
    request_id: str,
    feature: str,
    bot_id: str,
    scholarship_id: str | None,
    status: str | None,
    turns: int,
    input_chars: int,
    output_chars: int,
    credits: float | None,
    elapsed_ms: int | None,
    http_status: int | None,
    error: str | None = None,
    finish_reason: str | None = None,
) -> dict[str, Any]:
    """기록한 내용을 그대로 돌려준다. 질문·답변 본문과 학생 정보는 인자로 받지 않는다."""
    record: dict[str, Any] = {
        "ts": datetime.now(KST).isoformat(timespec="seconds"),
        "request_id": request_id,
        "feature": feature,
        "bot_id": bot_id,
        "scholarship_id": scholarship_id,
        "status": status,
        "turns": turns,
        "input_chars": input_chars,
        "output_chars": output_chars,
        "credits": credits,
        "elapsed_ms": elapsed_ms,
        "http_status": http_status,
        "error": error,
        "finish_reason": finish_reason,  # "stop"이 아니면 부분 응답일 수 있음 (200이어도)
    }
    line = json.dumps(record, ensure_ascii=False)
    logger.info(line)
    path = os.environ.get("SSA_LLM_LOG_PATH")
    if path:
        try:
            p = Path(path)
            p.parent.mkdir(parents=True, exist_ok=True)
            with p.open("a", encoding="utf-8") as f:
                f.write(line + "\n")
        except OSError:
            logger.warning("llm 로그 파일에 쓰지 못했어요: %s", path)
    return record
