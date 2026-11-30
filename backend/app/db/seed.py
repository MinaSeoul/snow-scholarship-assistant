"""파일(JSON·CSV) → DB 시드

서버를 시작할 때(DATABASE_URL이 있을 때)와 scripts/seed.py에서 쓴다.
성공하면 db_enabled()가 True가 되어 서비스가 DB에서 읽는다. 실패하면 파일로 계속 동작한다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import logging

from app.db.repository import replace_all
from app.db.session import get_engine, mark_ready

# uvicorn이 로그 출력을 설정해 두는 로거 (ssa.* 로거의 INFO는 기본 설정에서 출력되지 않음)
log = logging.getLogger("uvicorn.error")


def seed_from_files() -> dict[str, int]:
    """파일을 읽어 DB를 통째로 다시 채운다. DATABASE_URL이 없으면 RuntimeError."""
    # 서비스 모듈은 여기서 불러온다 (서비스가 이 패키지를 불러오므로 순환을 피함)
    from app.services.documents import load_issuers_from_files
    from app.services.history import load_history_from_csv
    from app.services.mock_portal import list_students_from_files
    from app.services.scholarships import load_scholarships_from_files

    engine = get_engine()
    if engine is None:
        raise RuntimeError("DATABASE_URL이 설정되지 않았어요")
    scholarships = load_scholarships_from_files().items
    issuers = list(load_issuers_from_files().items.values())
    history = list(load_history_from_csv())
    students = list_students_from_files()
    replace_all(engine, scholarships, issuers, history, students)
    counts = {
        "scholarships": len(scholarships), "issuers": len(issuers),
        "history": len(history), "virtual_students": len(students),
    }
    mark_ready(True)
    return counts


def init_db_if_configured() -> None:
    """서버 시작 때 호출. 어떤 오류도 서버를 막지 않는다."""
    from app.db.session import database_url

    if database_url() is None:
        log.info("DATABASE_URL이 없어서 파일에서 읽어요")
        return
    try:
        counts = seed_from_files()
        log.info("DB 시드 완료: %s", counts)
        from app.services.notifications import process_pending

        process_pending()  # 지난번에 처리하지 못한 알림 작업을 다시 시도 (실패해도 서버는 계속한다)
    except Exception:
        mark_ready(False)
        log.exception("DB 시드에 실패해서 파일에서 읽어요")
