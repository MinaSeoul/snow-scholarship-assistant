"""테스트 공통 설정

AI 호출·로그인 제한(app/services/guards.py)은 프로세스 메모리에 호출 기록을 쌓는다.
테스트마다 기록을 비우고, 제한은 넉넉하게 둔다. 제한 자체를 확인하는 테스트(test_guards.py)만 값을 낮춰 쓴다.
"""
import pytest

from app.services import guards


@pytest.fixture(autouse=True)
def _reset_guards(monkeypatch):
    guards.reset()
    for name, value in {
        "AI_RATE_PER_IP_PER_MIN": "0", "AI_RATE_GLOBAL_PER_MIN": "0", "AI_MAX_CONCURRENT": "0", "AI_DAILY_BUDGET": "0",
        "ADMIN_LOGIN_MAX_FAILS_PER_IP": "0", "ADMIN_LOGIN_MAX_FAILS_GLOBAL": "0",
    }.items():
        monkeypatch.setenv(name, value)
    yield
    guards.reset()
