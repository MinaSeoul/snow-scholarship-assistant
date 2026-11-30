"""공고 로더: data/scholarships/{internal,external}/<id>.json → models.Scholarship

공고는 공유 모델(app/models.py의 Scholarship)로 검증해서 읽는다.
읽지 못한 파일은 조용히 지우지 않고 경고 문구로 돌려주고 로그에도 남긴다.
- 모델과 맞지 않는 파일 (예: 예전 평평한 형식)
- 검수 전(review.status != approved) 파일

담당: ① 백엔드·판정
"""
import json
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path

from pydantic import ValidationError

from app.models import Scholarship

log = logging.getLogger("ssa.scholarships")

SCHOLARSHIPS_DIR = Path(__file__).resolve().parents[3] / "data" / "scholarships"
SOURCES = ("internal", "external")
_ID = re.compile(r"^[A-Za-z0-9_-]+$")


@dataclass
class LoadResult:
    items: list[Scholarship] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _read(path: Path, folder: str) -> tuple[Scholarship | None, str | None]:
    """(공고, 경고). 둘 중 하나만 값이 있다. folder는 파일이 들어 있는 폴더(internal/external)."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return None, f"{path.name}: 파일을 읽지 못했어요 ({type(exc).__name__})"
    try:
        scholarship = Scholarship.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        return None, f"{path.name}: 공고 형식(Scholarship)과 달라 건너뛰었어요 ({where}: {first['msg']})"
    # 리스트는 파일 안의 id를, /judge·/dday는 파일 이름을 쓰므로 둘이 같아야 상세에서 404가 나지 않는다.
    if scholarship.id != path.stem:
        return None, f"{path.name}: 파일 이름과 id({scholarship.id})가 달라 건너뛰었어요. 파일 이름을 id와 같게 해 주세요"
    if scholarship.source != folder:
        return None, f"{path.name}: source({scholarship.source})와 폴더({folder})가 달라 건너뛰었어요"
    if scholarship.review.status != "approved":
        return None, f"{path.name}: 검수 전(draft)이라 건너뛰었어요"
    return scholarship, None


def load_scholarships_from_files() -> LoadResult:
    result = LoadResult()
    for source in SOURCES:
        for path in sorted((SCHOLARSHIPS_DIR / source).glob("*.json")):
            scholarship, warning = _read(path, source)
            if scholarship is not None:
                result.items.append(scholarship)
            else:
                result.warnings.append(warning or f"{path.name}: 알 수 없는 이유로 건너뛰었어요")
    for warning in result.warnings:
        log.warning("공고 건너뜀: %s", warning)
    return result


def get_scholarship_from_files(scholarship_id: str) -> Scholarship | None:
    """없거나 읽을 수 없으면 None (읽을 수 없는 이유는 로그에 남긴다)."""
    if not _ID.match(scholarship_id):
        return None
    for source in SOURCES:
        path = SCHOLARSHIPS_DIR / source / f"{scholarship_id}.json"
        if path.is_file():
            scholarship, warning = _read(path, source)
            if warning:
                log.warning("공고 건너뜀: %s", warning)
            return scholarship
    return None


# ---------- DB가 켜져 있으면 DB, 아니면 파일 ----------
# DATABASE_URL이 없거나 시작 때 시드가 실패했으면 db_enabled()가 False라 파일에서 읽는다.
# DB를 읽다가 오류가 나도 서비스가 멈추지 않도록 파일로 돌아간다.


def load_scholarships() -> LoadResult:
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_edits, read_scholarships
            from app.services.admin import overlay

            engine = get_engine()
            # 관리자 승인 상태를 반영한다: 승인 전·확인 필요 공고는 빼고, 승인본이 있으면 그 값으로 바꾼다.
            return LoadResult(items=overlay(read_scholarships(engine), read_edits(engine)))
        except Exception:
            log.exception("DB에서 공고를 읽지 못해 파일에서 읽어요")
    return load_scholarships_from_files()


def get_base_scholarship(scholarship_id: str) -> Scholarship | None:
    """관리자 승인 상태를 반영하지 않은 기본 공고 (관리자 화면용). DB가 켜져 있으면 DB, 아니면 파일."""
    if not _ID.match(scholarship_id):
        return None
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_scholarship

            return read_scholarship(get_engine(), scholarship_id)
        except Exception:
            log.exception("DB에서 공고를 읽지 못해 파일에서 읽어요")
    return get_scholarship_from_files(scholarship_id)


def load_base_scholarships() -> list[Scholarship]:
    """관리자 승인 상태를 반영하지 않은 기본 공고 전체 (관리자 목록용)."""
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_scholarships

            return read_scholarships(get_engine())
        except Exception:
            log.exception("DB에서 공고를 읽지 못해 파일에서 읽어요")
    return load_scholarships_from_files().items


def get_scholarship(scholarship_id: str) -> Scholarship | None:
    """없거나 읽을 수 없으면 None."""
    if not _ID.match(scholarship_id):
        return None
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_edit, read_scholarship
            from app.services.admin import overlay_one

            engine = get_engine()
            base = read_scholarship(engine, scholarship_id)
            return overlay_one(base, read_edit(engine, scholarship_id)) if base else None
        except Exception:
            log.exception("DB에서 공고를 읽지 못해 파일에서 읽어요")
    return get_scholarship_from_files(scholarship_id)
