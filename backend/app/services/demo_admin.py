"""시연용 관리자 수정 내역 넣기 (data/demo/admin_history.json, scripts/build_demo_admin_history.py가 만든다)

시연 초기화(/internal/demo/reset)가 부른다. 공고마다 '등록 → 검수 수정 → 승인'(일부는 기준일 전날 '확인 완료')을
시연 기준일보다 앞선 시각으로 넣는다. 수정 내용은 검수 전 추출 초안과 승인본의 실제 차이다.
승인본은 이미 data/scholarships에 반영돼 있으므로 approved(수정본)는 비워 두고 상태만 '승인'으로 둔다.

- 등록은 공고 모집 시작 뒤 며칠 안(모집 시작일을 모르면 기준일 며칠 전), 승인은 그날이나 다음 날이다.
  모든 기록은 마감일과 기준일 전날을 넘지 않는다. 모집 시작이 기준일 당일 이후인 공고는 넣지 않는다.
- '다시 확인'(확인 완료) 기록은 기준일에 아직 모집 중인 공고에만 기준일 전날 넣는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta
from pathlib import Path

from sqlalchemy import Engine

from app.db import repository
from app.models import Scholarship
from app.services.dates import KST

HISTORY_PATH = Path(__file__).resolve().parents[3] / "data" / "demo" / "admin_history.json"
RECHECK_NOTE = "공고 원문과 다시 대조함"


def _at(day: date, hhmm: str, plus_minutes: int = 0) -> str:
    hour, minute = (int(x) for x in hhmm.split(":"))
    moment = datetime.combine(day, time(hour, minute), tzinfo=KST) + timedelta(minutes=plus_minutes)
    return moment.isoformat(timespec="seconds")


def build_records(today: date, scholarships: dict[str, Scholarship], path: Path = HISTORY_PATH) -> list[dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    by = payload["by"]
    last_day = today - timedelta(days=1)
    records = []
    for item in payload["records"]:
        base = scholarships.get(item["scholarship_id"])
        if base is None:
            continue
        posted = base.recruit_start.astimezone(KST).date() if base.recruit_start else None
        if posted is not None and posted >= today:
            continue  # 기준일에는 아직 공고가 없다
        deadlines = [d.astimezone(KST).date() for d in (base.deadlines.school, base.deadlines.foundation) if d]
        closes = min([max(deadlines), last_day]) if deadlines else last_day
        # 공고가 올라온 뒤 며칠 안에 등록한다. 게시일을 모르면 기준일 며칠 전. 마감·기준일 전날을 넘기지 않는다
        if posted is not None:
            day = posted + timedelta(days=item["days_before"] % 3)
        else:
            day = today - timedelta(days=item["days_before"])
        day = min(day, closes)
        approve_day = min(day + timedelta(days=1 if item["approve_next_day"] else 0), closes)
        registered = _at(day, item["register_at"])
        approved = _at(approve_day, item["approve_at"])
        if approved <= registered:  # 같은 날 승인 시각이 등록보다 이르면 등록 2시간 뒤로
            approved = _at(day, item["register_at"], 120)
        entries = [{"at": registered, "by": by, "action": "register", "note": None, "changes": []}]
        if item["changes"]:
            entries.append({
                "at": _at(day, item["register_at"], item["edit_minutes"]), "by": by, "action": "edit",
                "note": None, "changes": item["changes"],
            })
        entries.append({"at": approved, "by": by, "action": "approve", "note": None, "changes": []})
        last_verified = approved
        if item["recheck"] and approve_day < last_day and closes == last_day:  # 아직 모집 중인 공고만 다시 확인
            last_verified = _at(last_day, "10:30")
            entries.append({"at": last_verified, "by": by, "action": "approve", "note": RECHECK_NOTE, "changes": []})
        records.append({
            "scholarship_id": base.id, "state": "approved", "last_verified_at": last_verified, "changed_at": None,
            "entries": entries,
        })
    return records


def seed_admin_history(engine: Engine, today: date, scholarships: list[Scholarship]) -> int:
    """시연 기준일에 맞춘 관리자 수정 내역을 넣는다. 넣은 내역 줄 수를 돌려준다."""
    records = build_records(today, {s.id: s for s in scholarships})
    return repository.replace_admin_history(engine, records)
