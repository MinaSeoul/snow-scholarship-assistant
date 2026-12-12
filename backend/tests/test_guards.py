"""AI 호출 보호와 관리자 로그인 실패 제한 테스트 (app/services/guards.py)

AI 챗봇은 가짜로 바꿔 끼우고, 제한 값은 환경변수로 낮춰서 쓴다 (conftest가 기본은 모두 끈다).
담당: ① 백엔드·판정
"""
import threading

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import guards
from app.snowchat.client import ChatCompletion, get_settings, get_snowchat_client

client = TestClient(app)
PASSWORD = "test-pass-123"
ASK = {"student_id": "VS-0001", "scholarship_id": "EX-2026-016", "question": "자격이 되나요?"}


class FakeClient:
    def chat(self, bot_id, messages):
        return ChatCompletion(content="네, 조건을 확인해 보세요.", credits=1.0, elapsed_ms=5, http_status=200, finish_reason="stop")


@pytest.fixture(autouse=True)
def fake_bot(monkeypatch):
    monkeypatch.setattr(get_settings(), "snowchat_list_chatbot_id", "59859")
    app.dependency_overrides[get_snowchat_client] = lambda: FakeClient()
    yield
    app.dependency_overrides.pop(get_snowchat_client, None)


def ask(ip: str | None = None):
    headers = {"X-Forwarded-For": ip} if ip else {}
    return client.post("/chat/counsel", json=ASK, headers=headers)


def test_no_limit_by_default_in_tests():
    assert all(ask().status_code == 200 for _ in range(5))


def test_per_ip_limit_blocks_one_visitor_only(monkeypatch):
    monkeypatch.setenv("AI_RATE_PER_IP_PER_MIN", "2")
    assert ask("1.1.1.1").status_code == 200 and ask("1.1.1.1").status_code == 200
    blocked = ask("1.1.1.1")
    assert blocked.status_code == 429 and "Retry-After" in blocked.headers
    assert "AI 요청이 많이 몰려" in blocked.json()["detail"]
    assert ask("2.2.2.2").status_code == 200  # 다른 접속자는 영향 없다


def test_global_per_minute_limit_blocks_everyone(monkeypatch):
    monkeypatch.setenv("AI_RATE_GLOBAL_PER_MIN", "3")
    assert [ask(f"9.9.9.{i}").status_code for i in range(3)] == [200, 200, 200]
    assert ask("9.9.9.99").status_code == 429


def test_daily_budget_stops_ai_but_not_other_apis(monkeypatch):
    monkeypatch.setenv("AI_DAILY_BUDGET", "2")
    assert ask().status_code == 200 and ask().status_code == 200
    done = ask()
    assert done.status_code == 503 and "오늘 AI 사용량을 모두 썼어요" in done.json()["detail"]
    assert client.get("/health").status_code == 200
    assert client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "EX-2026-016"}).status_code == 200


def test_daily_budget_resets_the_next_day(monkeypatch):
    from datetime import datetime, timedelta, timezone

    day = {"now": datetime(2026, 12, 11, 10, 0, tzinfo=timezone(timedelta(hours=9)))}
    monkeypatch.setattr(guards, "real_now_kst", lambda: day["now"])
    monkeypatch.setenv("AI_DAILY_BUDGET", "1")
    assert ask().status_code == 200
    assert ask().status_code == 503
    day["now"] += timedelta(days=1)
    assert ask().status_code == 200


def test_concurrent_limit_rejects_when_all_slots_are_busy(monkeypatch):
    monkeypatch.setenv("AI_MAX_CONCURRENT", "1")
    entered, release = threading.Event(), threading.Event()

    class SlowClient:
        def chat(self, bot_id, messages):
            entered.set()
            release.wait(5)
            return FakeClient().chat(bot_id, messages)

    app.dependency_overrides[get_snowchat_client] = lambda: SlowClient()
    first = {}
    t = threading.Thread(target=lambda: first.setdefault("r", ask()))
    t.start()
    assert entered.wait(5)
    assert ask().status_code == 429  # 자리가 하나뿐이라 두 번째는 바로 거절
    release.set()
    t.join(5)
    assert first["r"].status_code == 200
    app.dependency_overrides[get_snowchat_client] = lambda: FakeClient()
    assert ask().status_code == 200  # 끝나면 자리가 돌아온다


def test_a_failed_request_gives_the_slot_back(monkeypatch):
    monkeypatch.setenv("AI_MAX_CONCURRENT", "1")
    assert client.post("/chat/counsel", json={**ASK, "scholarship_id": "없는-공고"}).status_code == 404
    assert ask().status_code == 200


def test_feedback_endpoints_are_guarded_too(monkeypatch):
    monkeypatch.setenv("AI_DAILY_BUDGET", "1")
    body = {"scholarship_id": "EX-2026-023", "essay_index": 2, "draft": "저는 사학과 학생입니다."}
    first = client.post("/feedback/review", json=body)  # 예산 1건을 쓴다 (챗봇 설정이 없으면 다른 이유로 503일 수 있다)
    assert "오늘 AI 사용량" not in first.json().get("detail", "")
    for path, payload in [
        ("/feedback/review", body),
        ("/feedback/coach", {"scholarship_id": "EX-2026-023", "message": "소재를 찾고 싶어요"}),
        ("/feedback/draft", {"scholarship_id": "EX-2026-023", "essay_index": 2, "experiences": "2025 청년회"}),
        ("/feedback/fit", {"scholarship_id": "EX-2026-023", "experiences": "2025 청년회"}),
        ("/chat/overview", {"student_id": "VS-0001", "question": "뭐 지원할까요?"}),
    ]:
        r = client.post(path, json=payload)
        assert r.status_code == 503 and "오늘 AI 사용량" in r.json()["detail"], path


def test_experience_file_convert_is_not_counted(monkeypatch):
    monkeypatch.setenv("AI_DAILY_BUDGET", "1")
    r = client.post("/feedback/experiences/convert", files={"file": ("a.txt", "2025 청년회 | 총무".encode(), "text/plain")})
    assert r.status_code != 503


# ---------- 관리자 로그인 ----------

@pytest.fixture
def admin_env(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("ADMIN_LOGIN_MAX_FAILS_PER_IP", "3")


def login(password: str, ip: str = "5.5.5.5"):
    return client.post("/admin/login", json={"admin_id": "AD-0001", "password": password}, headers={"X-Forwarded-For": ip})


def test_login_locks_after_repeated_failures_even_for_the_right_password(admin_env):
    assert [login("틀림").status_code for _ in range(3)] == [401, 401, 401]
    locked = login(PASSWORD)
    assert locked.status_code == 429 and "Retry-After" in locked.headers
    assert login(PASSWORD, ip="6.6.6.6").status_code == 200  # 다른 접속자는 로그인할 수 있다


def test_a_good_login_clears_the_visitors_failures(admin_env):
    login("틀림"); login("틀림")
    assert login(PASSWORD).status_code == 200
    assert [login("틀림").status_code for _ in range(2)] == [401, 401]  # 실패 기록이 다시 처음부터
    assert login(PASSWORD).status_code == 200


def test_global_login_failures_lock_everyone(admin_env, monkeypatch):
    monkeypatch.setenv("ADMIN_LOGIN_MAX_FAILS_PER_IP", "0")
    monkeypatch.setenv("ADMIN_LOGIN_MAX_FAILS_GLOBAL", "3")
    for i in range(3):
        assert login("틀림", ip=f"7.7.7.{i}").status_code == 401
    assert login(PASSWORD, ip="8.8.8.8").status_code == 429


def test_login_failure_count_expires(admin_env, monkeypatch):
    monkeypatch.setenv("ADMIN_LOGIN_LOCK_SECONDS", "1")
    for _ in range(3):
        login("틀림")
    assert login(PASSWORD).status_code == 429
    import time
    time.sleep(1.1)
    assert login(PASSWORD).status_code == 200


def test_client_key_uses_the_first_forwarded_address():
    from starlette.requests import Request

    def req(headers):
        return Request({"type": "http", "headers": [(k.encode(), v.encode()) for k, v in headers.items()], "client": ("10.0.0.1", 1)})

    assert guards.client_key(req({"x-forwarded-for": "203.0.113.7, 10.1.1.1"})) == "203.0.113.7"
    assert guards.client_key(req({})) == "10.0.0.1"
