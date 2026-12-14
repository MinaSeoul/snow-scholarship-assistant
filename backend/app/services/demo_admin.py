"""시연용 관리자 수정 내역 넣기 (data/demo/admin_history.json, scripts/build_demo_admin_history.py가 만든다)

시연 초기화(/internal/demo/reset)가 부른다. 공고마다 '등록 → 검수 수정 → 승인'을 시연 기준일보다 앞선 시각으로 넣는다.
수정 내용은 검수 전 추출 초안과 승인본의 실제 차이다.
승인본은 이미 data/scholarships에 반영돼 있으므로 approved(수정본)는 비워 두고 상태만 '승인'으로 둔다.

날짜 규칙 (학생은 승인된 확정본을 보고 지원을 준비하므로, 승인은 마감보다 넉넉히 앞서야 한다)
- 기준 마감은 학생이 맞춰야 하는 가장 이른 마감(교내 마감이 있으면 교내)이다.
- 승인은 기준 마감 8~26일 전. 공고 기간이 짧으면 게시 뒤 바로(다음 날) 승인한다.
  그 날짜가 기준일 전날보다 늦으면(마감이 먼 공고) 기준일 1~9일 전에 승인한다.
- 등록은 승인한 날이나 그 전날이고, 공고 게시일보다 앞서지 않는다. 등록·승인은 평일에 한다.
- 일부 공고만 승인 뒤 한 번 더 손본다 (followup).
  - "edit": 원문을 다시 보다 고칠 곳을 찾아 수정 반영 (검수 때 고친 항목 중 마지막 하나를 이때 고친 것으로 나눈다)
  - "recheck": 원문과 다시 대조했는데 바뀐 게 없어 확인 완료
  이 기록은 승인 3~8일 뒤이고, 기준 마감 7일 전과 기준일 전날을 넘지 않는다. 자리가 없으면 넣지 않는다.
- 작업자는 모두 장학팀 관리자 (by가 {"internal", "external"}이면 교내·외부를 나눠 쓴다).
모집 시작이 기준일 당일 이후인 공고는 넣지 않는다.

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
FOLLOWUP_EDIT_NOTE = "원문 다시 확인 중 수정"


def _at(day: date, hhmm: str, plus_minutes: int = 0) -> str:
    hour, minute = (int(x) for x in hhmm.split(":"))
    moment = datetime.combine(day, time(hour, minute), tzinfo=KST) + timedelta(minutes=plus_minutes)
    return moment.isoformat(timespec="seconds")


def _weekday(day: date, earliest: date | None, latest: date) -> date:
    """주말이면 앞 금요일로 (earliest보다 앞서면 다음 월요일로, latest를 넘으면 그대로)."""
    if day.weekday() < 5:
        return day
    back = day - timedelta(days=day.weekday() - 4)
    if earliest is None or back >= earliest:
        return back
    forward = day + timedelta(days=7 - day.weekday())
    return forward if forward <= latest else day


def _by(payload: dict, scholarship_id: str) -> str:
    by = payload["by"]
    if isinstance(by, str):
        return by
    return by["internal"] if scholarship_id.startswith("IN-") else by["external"]


def build_records(today: date, scholarships: dict[str, Scholarship], path: Path = HISTORY_PATH) -> list[dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    last_day = today - timedelta(days=1)
    records = []
    for item in payload["records"]:
        base = scholarships.get(item["scholarship_id"])
        if base is None:
            continue
        by = _by(payload, base.id)
        posted = base.recruit_start.astimezone(KST).date() if base.recruit_start else None
        if posted is not None and posted >= today:
            continue  # 기준일에는 아직 공고가 없다
        deadlines = [d.astimezone(KST).date() for d in (base.deadlines.school, base.deadlines.foundation) if d]
        due = min(deadlines) if deadlines else today + timedelta(days=30)
        closes = min(due - timedelta(days=1), last_day)  # 모든 기록은 이날을 넘지 않는다
        seed = item["days_before"]
        next_day = 1 if item["approve_next_day"] else 0

        # 승인: 기준 마감 8~26일 전. 마감이 멀면 기준일 1~9일 전. 게시 뒤로, 평일에
        approve_day = due - timedelta(days=8 + (seed * 5 + item["edit_minutes"]) % 19)
        if approve_day > last_day:
            approve_day = last_day - timedelta(days=seed % 9 + 1)
        earliest_approve = posted + timedelta(days=next_day) if posted else None
        if earliest_approve is not None:
            approve_day = max(approve_day, earliest_approve)
        approve_day = min(_weekday(approve_day, earliest_approve, closes), closes)
        day = approve_day - timedelta(days=next_day)
        if posted is not None:
            day = max(day, posted)
        if day.weekday() >= 5:
            day = approve_day  # 주말 등록 대신 승인한 날 등록

        changes = list(item["changes"])
        followup = item.get("followup")
        later = []
        if followup == "edit" and len(changes) >= 2:
            later = changes[-1:]
            changes = changes[:-1]

        registered = _at(day, item["register_at"])
        approved = _at(approve_day, item["approve_at"])
        if approved <= registered:  # 같은 날 승인 시각이 등록보다 이르면 등록 2시간 뒤로
            approved = _at(day, item["register_at"], 120)
        entries = [{"at": registered, "by": by, "action": "register", "note": None, "changes": []}]
        if changes:
            entries.append({
                "at": _at(day, item["register_at"], item["edit_minutes"]), "by": by, "action": "edit",
                "note": None, "changes": changes,
            })
        entries.append({"at": approved, "by": by, "action": "approve", "note": None, "changes": []})
        last_verified, changed_at = approved, None

        if followup in ("edit", "recheck"):
            limit = min(due - timedelta(days=7), last_day)
            again = approve_day + timedelta(days=3 + item["edit_minutes"] % 6)
            again = _weekday(min(again, limit), approve_day + timedelta(days=1), limit)
            if approve_day < again <= limit:
                hhmm = f"{10 + seed % 7:02d}:{(item['edit_minutes'] * 7) % 60:02d}"
                last_verified = _at(again, hhmm)
                if followup == "edit" and later:
                    changed_at = last_verified
                    entries.append({"at": last_verified, "by": by, "action": "approve", "note": FOLLOWUP_EDIT_NOTE,
                                    "changes": later})
                else:
                    entries.append({"at": last_verified, "by": by, "action": "approve", "note": RECHECK_NOTE,
                                    "changes": []})
        if later and changed_at is None:  # 다시 볼 자리가 없으면 검수 때 함께 고친 것으로 둔다
            if changes:
                entries[1]["changes"] = changes + later
            else:
                entries.insert(1, {"at": _at(day, item["register_at"], item["edit_minutes"]), "by": by,
                                   "action": "edit", "note": None, "changes": later})
        records.append({
            "scholarship_id": base.id, "state": "approved", "last_verified_at": last_verified, "changed_at": changed_at,
            "entries": entries,
        })
    return records


def seed_admin_history(engine: Engine, today: date, scholarships: list[Scholarship]) -> int:
    """시연 기준일에 맞춘 관리자 수정 내역을 넣는다. 넣은 내역 줄 수를 돌려준다."""
    records = build_records(today, {s.id: s for s in scholarships})
    return repository.replace_admin_history(engine, records)
