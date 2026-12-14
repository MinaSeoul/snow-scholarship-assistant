"""시연 기준일(DEMO_TODAY)과 시연 직전 초기화(/internal/demo/reset) 테스트"""
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.services import dates
from app.services.scholarships import load_scholarships

client = TestClient(app)
TOKEN = {"X-Cron-Token": "test-cron"}


@pytest.fixture
def demo(monkeypatch):
    monkeypatch.setenv("DEMO_TODAY", "2026-11-28")


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("CRON_TOKEN", "test-cron")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


def test_without_demo_today_uses_the_real_date(monkeypatch):
    monkeypatch.delenv("DEMO_TODAY", raising=False)
    assert dates.demo_today() is None
    assert "demo_today" not in client.get("/health/data").json()


def test_demo_today_changes_only_the_date(demo):
    now = dates.now_kst()
    assert now.date() == date(2026, 11, 28)
    assert now.utcoffset() == dates.KST.utcoffset(None)
    assert client.get("/health/data").json()["demo_today"] == "2026-11-28"


def test_invalid_demo_today_is_ignored(monkeypatch):
    monkeypatch.setenv("DEMO_TODAY", "11/24")
    assert dates.demo_today() is None


def test_most_notices_are_open_on_the_demo_day(demo):
    open_items = [s for s in load_scholarships().items if s.rolling or any(
        d is not None and dates.dday(d.isoformat()) and not dates.dday(d.isoformat()).closed
        for d in (s.deadlines.school, s.deadlines.foundation)
    )]
    assert len(open_items) >= 14


def test_reset_needs_token_and_demo_mode(db, monkeypatch):
    monkeypatch.delenv("DEMO_TODAY", raising=False)
    assert client.post("/internal/demo/reset").status_code == 401
    assert client.post("/internal/demo/reset", headers=TOKEN).status_code == 409


def test_reset_clears_activity_and_prepares_the_award_check(db, demo):
    client.put("/scraps/EX-2026-018", params={"student_id": "VS-0002"})
    client.put("/applications/EX-2026-022", params={"student_id": "VS-0003"})
    res = client.post("/internal/demo/reset", headers=TOKEN)
    assert res.status_code == 200
    body = res.json()
    assert body["demo_today"] == "2026-11-28" and body["student_id"] == "VS-0001" and body["scholarship_id"] == "IN-2026-004"
    assert body["cleared"]["scraps"] == 1 and body["cleared"]["applications"] == 1
    assert client.get("/scraps", params={"student_id": "VS-0002"}).json()["count"] == 0
    assert client.get("/applications", params={"student_id": "VS-0003"}).json()["count"] == 0

    mine = client.get("/applications", params={"student_id": "VS-0001"}).json()["items"]
    assert [(a["scholarship_id"], a["status"], a["ask_due"]) for a in mine] == [("IN-2026-004", "applying", True)]
    inbox = client.get("/notifications", params={"student_id": "VS-0001"}).json()["items"]
    assert [n["kind"] for n in inbox] == ["award_check"]


def test_reset_rejects_unknown_ids(db, demo):
    assert client.post("/internal/demo/reset", headers=TOKEN, json={"student_id": "VS-9999"}).status_code == 404
    assert client.post("/internal/demo/reset", headers=TOKEN, json={"scholarship_id": "NONE-1"}).status_code == 404


def test_no_real_mail_in_demo_mode(db, demo):
    assert client.post("/internal/deadline-alerts/run", headers=TOKEN).status_code == 409


# ---------- 시연용 관리자 수정 내역 ----------

def _admin_headers(monkeypatch) -> dict:
    monkeypatch.setenv("ADMIN_PASSWORD", "test-pass-123")
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": "test-pass-123"}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_reset_puts_admin_history_before_the_demo_day(db, demo, monkeypatch):
    body = client.post("/internal/demo/reset", headers=TOKEN).json()
    assert body["admin_history"] > 31 * 2  # 공고마다 등록·승인 이상
    detail = client.get("/admin/scholarships/EX-2026-025", headers=_admin_headers(monkeypatch)).json()
    history = detail["record"]["history"] if "record" in detail else detail["history"]
    assert {h["by"] for h in history} == {"장학팀 관리자"}
    assert all(h["at"] < "2026-11-28" for h in history)
    actions = [h["action"] for h in reversed(history)]
    assert actions[0] == "register" and "approve" in actions
    edit = next(h for h in history if h["action"] == "edit")
    assert any(c["label"] == "자격 조건" and "현재 학년" in c["after"] for c in edit["changes"])


def test_reset_puts_student_reported_awards(db, demo, monkeypatch):
    client.post("/internal/demo/reset", headers=TOKEN)
    res = client.get("/admin/scholarships/EX-2026-024/recipients.csv", headers=_admin_headers(monkeypatch))
    rows = res.content.decode("utf-8-sig").splitlines()
    assert rows == [
        "이름,학번,금액,출처",
        "김서윤,2513087,2000000,학생 입력",
        "이하린,2526541,2000000,학생 입력",
        "응우옌 티 린,2541792,2000000,학생 입력",
    ]


def test_reset_can_skip_admin_history(db, demo):
    assert client.post("/internal/demo/reset", headers=TOKEN, json={"admin_history": False}).json()["admin_history"] == 0


def test_admin_work_is_stamped_with_the_demo_day(db, demo, monkeypatch):
    client.post("/internal/demo/reset", headers=TOKEN)
    headers = _admin_headers(monkeypatch)
    res = client.post("/admin/scholarships/EX-2026-012/approve", headers=headers, json={})
    assert res.status_code == 200, res.text
    detail = client.get("/admin/scholarships/EX-2026-012", headers=headers).json()
    history = detail["record"]["history"] if "record" in detail else detail["history"]
    assert history[0]["at"].startswith("2026-11-28T") and history[0]["at"].endswith("+09:00")
    assert history[0]["by"] == "장학팀 관리자"


def test_demo_admin_history_stays_between_posting_and_deadline():
    from app.services.demo_admin import build_records
    from app.services.scholarships import load_scholarships_from_files

    today = date(2026, 11, 28)
    notices = {s.id: s for s in load_scholarships_from_files().items}
    records = build_records(today, notices)
    assert len(records) == 31
    for r in records:
        base = notices[r["scholarship_id"]]
        times = [e["at"] for e in r["entries"]]
        assert times == sorted(times) and times[-1] < today.isoformat(), r["scholarship_id"]
        if base.recruit_start:
            assert times[0][:10] >= base.recruit_start.date().isoformat(), r["scholarship_id"]
        deadlines = [d for d in (base.deadlines.school, base.deadlines.foundation) if d]
        if deadlines:
            due = min(deadlines).date()
            assert times[-1][:10] < due.isoformat(), r["scholarship_id"]  # 학생이 맞춰야 하는 첫 마감 전에 끝난다
            approved = next(e["at"] for e in r["entries"] if e["action"] == "approve")
            short = base.recruit_start and (due - base.recruit_start.date()).days < 10
            assert short or (due - date.fromisoformat(approved[:10])).days >= 7, r["scholarship_id"]  # 마감 1주 이상 전 승인
        assert all(date.fromisoformat(e["at"][:10]).weekday() < 5 for e in r["entries"]), r["scholarship_id"]
        assert r["last_verified_at"] == times[-1]
