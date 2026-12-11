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
    monkeypatch.setenv("DEMO_TODAY", "2026-11-24")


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
    assert now.date() == date(2026, 11, 24)
    assert now.utcoffset() == dates.KST.utcoffset(None)
    assert client.get("/health/data").json()["demo_today"] == "2026-11-24"


def test_invalid_demo_today_is_ignored(monkeypatch):
    monkeypatch.setenv("DEMO_TODAY", "11/24")
    assert dates.demo_today() is None


def test_most_notices_are_open_on_the_demo_day(demo):
    open_items = [s for s in load_scholarships().items if s.rolling or any(
        d is not None and dates.dday(d.isoformat()) and not dates.dday(d.isoformat()).closed
        for d in (s.deadlines.school, s.deadlines.foundation)
    )]
    assert len(open_items) >= 18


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
    assert body["demo_today"] == "2026-11-24" and body["student_id"] == "VS-0001" and body["scholarship_id"] == "EX-2026-021"
    assert body["cleared"]["scraps"] == 1 and body["cleared"]["applications"] == 1
    assert client.get("/scraps", params={"student_id": "VS-0002"}).json()["count"] == 0
    assert client.get("/applications", params={"student_id": "VS-0003"}).json()["count"] == 0

    mine = client.get("/applications", params={"student_id": "VS-0001"}).json()["items"]
    assert [(a["scholarship_id"], a["status"], a["ask_due"]) for a in mine] == [("EX-2026-021", "applying", True)]
    inbox = client.get("/notifications", params={"student_id": "VS-0001"}).json()["items"]
    assert [n["kind"] for n in inbox] == ["award_check"]


def test_reset_rejects_unknown_ids(db, demo):
    assert client.post("/internal/demo/reset", headers=TOKEN, json={"student_id": "VS-9999"}).status_code == 404
    assert client.post("/internal/demo/reset", headers=TOKEN, json={"scholarship_id": "NONE-1"}).status_code == 404


def test_no_real_mail_in_demo_mode(db, demo):
    assert client.post("/internal/deadline-alerts/run", headers=TOKEN).status_code == 409
