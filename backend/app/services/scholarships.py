"""장학금 조건 로더 (v0: data/scholarships/{internal,external}/<id>.json)

😎의 추출 결과가 같은 형태({id, name, conditions, evidence})로 들어오면 그대로 쓴다.

담당: ① 백엔드·판정
"""
import json
import re
from pathlib import Path
from typing import Any

SCHOLARSHIPS_DIR = Path(__file__).resolve().parents[3] / "data" / "scholarships"
_ID = re.compile(r"^[A-Za-z0-9_-]+$")


def get_scholarship(scholarship_id: str) -> dict[str, Any] | None:
    if not _ID.match(scholarship_id):
        return None
    for sub in ("internal", "external"):
        path = SCHOLARSHIPS_DIR / sub / f"{scholarship_id}.json"
        if path.is_file():
            return json.loads(path.read_text(encoding="utf-8"))
    return None
