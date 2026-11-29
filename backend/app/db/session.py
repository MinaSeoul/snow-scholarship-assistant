"""DB 연결

DATABASE_URL이 없으면 DB를 쓰지 않는다 (공고·발급처·이력·학생을 JSON·CSV 파일에서 읽음).
DATABASE_URL이 있어도 서버를 시작할 때 시드가 성공해야만 DB에서 읽는다 (db_enabled).
시드가 실패하거나 DB에 닿지 못하면 파일로 계속 동작한다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging
import os
from functools import lru_cache

from sqlalchemy import Engine, create_engine

log = logging.getLogger("ssa.db")

# 이 프로세스에서 시드가 끝난 뒤에만 True
_ready = False


def database_url() -> str | None:
    """환경변수 DATABASE_URL. Render가 주는 postgres:// 주소는 psycopg 드라이버 형식으로 바꾼다."""
    url = (os.environ.get("DATABASE_URL") or "").strip()
    if not url:
        return None
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


@lru_cache(maxsize=4)
def _engine_for(url: str) -> Engine:
    return create_engine(url, pool_pre_ping=True, future=True)


def get_engine() -> Engine | None:
    url = database_url()
    return _engine_for(url) if url else None


def db_enabled() -> bool:
    return _ready and database_url() is not None


def mark_ready(value: bool) -> None:
    global _ready
    _ready = value
