"""시작할 때 기존 테이블에 빠진 열을 더한다 (Alembic이 없어서 create_all이 못 하는 일)

create_all은 없는 테이블만 만들고 이미 있는 테이블에 열을 더하지 않는다. 새 열이 필요하면 여기 COLUMNS에 적는다.
열이 이미 있으면 아무것도 하지 않는다 (몇 번을 불러도 안전).

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging

from sqlalchemy import Engine, inspect, text

log = logging.getLogger("uvicorn.error")

# (테이블, 열, Postgres 정의, SQLite 정의)
COLUMNS: list[tuple[str, str, str, str]] = [
    ("scraps", "alert_enabled", "BOOLEAN NOT NULL DEFAULT FALSE", "BOOLEAN NOT NULL DEFAULT 0"),
]


def ensure_columns(engine: Engine) -> list[str]:
    """빠진 열을 더하고, 더한 열의 이름(테이블.열)을 돌려준다."""
    added: list[str] = []
    inspector = inspect(engine)
    for table, column, postgres_ddl, sqlite_ddl in COLUMNS:
        if not inspector.has_table(table):
            continue  # 테이블이 없으면 create_all이 열까지 만든다
        if column in {c["name"] for c in inspector.get_columns(table)}:
            continue
        ddl = sqlite_ddl if engine.dialect.name == "sqlite" else postgres_ddl
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
        added.append(f"{table}.{column}")
        log.info("열 추가: %s.%s", table, column)
    return added
