"""프로필 자료: 마스터 자소서·이력 자료 저장

학생이 프로필에서 미리 써 두고 올려 두면, 공고의 지원서 작성 화면이 불러와 쓴다 (공고에서 일부를 빼고 쓸 수도 있다).
- 마스터 자소서 항목은 data/master_essay_template.json이 정한다 (항목 5개, 모두 선택, 항목당 2,000자).
- 이력 자료는 파일을 저장하지 않고 정리된 텍스트만 저장한다 (경험 목록 변환 규칙은 services/experience_file.py).
- DB가 있어야 동작한다. 테이블은 시드가 지우지 않아서 서버를 다시 시작해도 남는다.
- 글 내용은 로그에 남기지 않는다.

담당: ① 백엔드·판정 (D 묶음)
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services.dates import now_kst

TEMPLATE_PATH = Path(__file__).resolve().parents[3] / "data" / "master_essay_template.json"
MAX_EXPERIENCE_FILES = 5
MAX_EXPERIENCE_CHARS = 4000  # 이력 자료 하나. 공고에서 코치에 보내는 경험 목록 한도(4,000자)와 같다


class MaterialsUnavailable(RuntimeError):
    """DB를 쓸 수 없어서 프로필 자료를 저장·조회할 수 없다."""


class MaterialsLimit(ValueError):
    """학생에게 그대로 보여 줄 수 있는 문장을 담는다 (이력 자료 개수 초과 등)."""


@lru_cache
def load_template() -> dict:
    return json.loads(TEMPLATE_PATH.read_text(encoding="utf-8"))


def item_ids() -> list[str]:
    return [i["id"] for i in load_template()["items"]]


def _engine():
    engine = get_engine()
    if engine is None or not db_enabled():
        raise MaterialsUnavailable("프로필 자료는 DB가 필요해요")
    return engine


def _now() -> str:
    return now_kst().isoformat(timespec="seconds")


def read_master(student_id: str) -> dict[str, tuple[str, str]]:
    return repository.read_master_essays(_engine(), student_id)


def save_master(student_id: str, item_id: str, text: str) -> str | None:
    """항목 글을 저장하고 수정 시각을 돌려준다. 공백뿐이거나 비어 있으면 지우고 None."""
    return repository.save_master_essay(_engine(), student_id, item_id, text.strip(), _now())


def list_experience_files(student_id: str) -> list[dict]:
    return repository.read_experience_files(_engine(), student_id)


def add_experience_file(student_id: str, name: str, kind: str, text: str) -> dict:
    row = repository.add_experience_file(_engine(), student_id, name, kind, text, _now(), MAX_EXPERIENCE_FILES)
    if row is None:
        raise MaterialsLimit(f"이력 자료는 {MAX_EXPERIENCE_FILES}개까지 올려 둘 수 있어요. 안 쓰는 자료를 지운 뒤 올려 주세요.")
    return row


def update_experience_file(student_id: str, file_id: int, name: str | None, text: str | None) -> dict | None:
    return repository.update_experience_file(_engine(), student_id, file_id, name, text, _now())


def remove_experience_file(student_id: str, file_id: int) -> None:
    repository.remove_experience_file(_engine(), student_id, file_id)
