"""AI 호출 보호와 관리자 로그인 실패 제한

담당: ① 백엔드·판정

왜 필요한가
- /chat·/feedback은 로그인 없이 서버의 SNOWCHAT 키로 AI를 부른다. 누가 반복해서 부르면 크레딧이 떨어지고,
  키 하나를 같이 쓰므로 분당 호출 한도(30건)에 걸려 다른 사용자도 429를 받는다.
- 관리자 로그인은 실패 횟수 제한이 없어 비밀번호를 무제한 대입해 볼 수 있다.

어떻게 막나 (모두 프로세스 메모리 기준. 서버를 다시 시작하면 초기화된다)
- AI 호출: 접속자(IP)별 분당 상한, 서버 전체 분당 상한, 동시 실행 상한, 하루 호출 예산(한국 시간 자정에 초기화).
- 로그인: 접속자(IP)별·서버 전체 실패 횟수 상한. 상한을 넘으면 맞는 비밀번호도 잠시 거절한다.

한계
- 접속자는 X-Forwarded-For의 첫 값(없으면 접속 주소)으로 구분한다. 이 값은 조작할 수 있어서 접속자별 상한은 "한 사람이 몰아서 쓰는 것"을 막는
  용도이고, 서버 전체 상한과 하루 예산이 실제 방어선이다.
- 서버가 여러 대로 늘면 상한도 서버별로 따로 센다 (지금은 한 대).

조절: 환경변수 (0 이하로 두면 그 상한을 끈다)
  AI_RATE_PER_IP_PER_MIN (기본 12), AI_RATE_GLOBAL_PER_MIN (기본 25), AI_MAX_CONCURRENT (기본 6), AI_DAILY_BUDGET (기본 800)
  ADMIN_LOGIN_MAX_FAILS_PER_IP (기본 5), ADMIN_LOGIN_MAX_FAILS_GLOBAL (기본 40), ADMIN_LOGIN_LOCK_SECONDS (기본 600)
"""
from __future__ import annotations

import math
import os
import threading
import time
from collections import deque
from collections.abc import Iterator

from fastapi import HTTPException, Request

from app.services.dates import real_now_kst

_MAX_TRACKED_KEYS = 5000  # 접속자 기록이 끝없이 늘지 않게

AI_BUSY = "지금 AI 요청이 많이 몰려 있어요. 잠시 후 다시 시도해 주세요."
AI_DAILY_DONE = "오늘 AI 사용량을 모두 썼어요. 내일 다시 이용해 주세요. 판정 결과와 공고 정보는 그대로 볼 수 있어요."
LOGIN_LOCKED = "로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요."


def _int_env(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    try:
        return int(raw) if raw else default
    except ValueError:
        return default


def client_key(request: Request) -> str:
    """접속자 구분 값. 프록시 뒤에서는 X-Forwarded-For의 첫 값을 쓴다."""
    forwarded = request.headers.get("x-forwarded-for", "")
    first = forwarded.split(",")[0].strip() if forwarded else ""
    if first:
        return first[:64]
    return request.client.host if request.client else "unknown"


class _Window:
    """키별로 최근 호출 시각을 모아 두는 슬라이딩 윈도."""

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = {}

    def _prune(self, key: str, now: float, seconds: float) -> deque[float]:
        q = self.hits.setdefault(key, deque())
        while q and now - q[0] >= seconds:
            q.popleft()
        if not q:
            self.hits.pop(key, None)
            q = self.hits.setdefault(key, deque())
        return q

    def count(self, key: str, now: float, seconds: float) -> int:
        return len(self._prune(key, now, seconds))

    def retry_after(self, key: str, now: float, seconds: float) -> int:
        q = self.hits.get(key)
        return max(1, math.ceil(seconds - (now - q[0]))) if q else 1

    def add(self, key: str, now: float) -> None:
        if len(self.hits) > _MAX_TRACKED_KEYS:
            self.hits.clear()
        self.hits.setdefault(key, deque()).append(now)

    def clear(self, key: str) -> None:
        self.hits.pop(key, None)


class _State:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.ai_ip = _Window()
        self.ai_global = _Window()
        self.day = ""
        self.day_count = 0
        self.running = 0
        self.login_ip = _Window()
        self.login_global = _Window()


_state = _State()


def reset() -> None:
    """상태를 비운다 (테스트용)."""
    global _state
    _state = _State()


def _too_many(detail: str, retry_after: int, status: int = 429) -> HTTPException:
    return HTTPException(status_code=status, detail=detail, headers={"Retry-After": str(retry_after)})


# ---------- AI 호출 ----------

def ai_guard(request: Request) -> Iterator[None]:
    """AI를 부르는 엔드포인트에 `dependencies=[Depends(ai_guard)]`로 붙인다."""
    per_ip = _int_env("AI_RATE_PER_IP_PER_MIN", 12)
    per_all = _int_env("AI_RATE_GLOBAL_PER_MIN", 25)
    concurrent = _int_env("AI_MAX_CONCURRENT", 6)
    budget = _int_env("AI_DAILY_BUDGET", 800)
    key = client_key(request)
    now = time.monotonic()
    st = _state
    with st.lock:
        today = real_now_kst().date().isoformat()  # 시연 기준일과 상관없이 실제 날짜로 하루 예산을 센다
        if st.day != today:
            st.day, st.day_count = today, 0
        if budget > 0 and st.day_count >= budget:
            raise _too_many(AI_DAILY_DONE, 3600, status=503)
        if per_ip > 0 and st.ai_ip.count(key, now, 60) >= per_ip:
            raise _too_many(AI_BUSY, st.ai_ip.retry_after(key, now, 60))
        if per_all > 0 and st.ai_global.count("*", now, 60) >= per_all:
            raise _too_many(AI_BUSY, st.ai_global.retry_after("*", now, 60))
        if concurrent > 0 and st.running >= concurrent:
            raise _too_many(AI_BUSY, 3)
        st.ai_ip.add(key, now)
        st.ai_global.add("*", now)
        st.day_count += 1
        st.running += 1
    try:
        yield
    finally:
        with st.lock:
            st.running = max(0, st.running - 1)


# ---------- 관리자 로그인 ----------

def login_check(request: Request) -> None:
    """실패가 너무 많이 쌓였으면 비밀번호를 보기 전에 거절한다."""
    max_ip = _int_env("ADMIN_LOGIN_MAX_FAILS_PER_IP", 5)
    max_all = _int_env("ADMIN_LOGIN_MAX_FAILS_GLOBAL", 40)
    lock = _int_env("ADMIN_LOGIN_LOCK_SECONDS", 600)
    key = client_key(request)
    now = time.monotonic()
    with _state.lock:
        if max_ip > 0 and _state.login_ip.count(key, now, lock) >= max_ip:
            raise _too_many(LOGIN_LOCKED, _state.login_ip.retry_after(key, now, lock))
        if max_all > 0 and _state.login_global.count("*", now, lock) >= max_all:
            raise _too_many(LOGIN_LOCKED, _state.login_global.retry_after("*", now, lock))


def login_failed(request: Request) -> None:
    key = client_key(request)
    now = time.monotonic()
    with _state.lock:
        _state.login_ip.add(key, now)
        _state.login_global.add("*", now)


def login_succeeded(request: Request) -> None:
    """맞게 입력하면 그 접속자의 실패 기록을 지운다 (전체 기록은 그대로 둔다)."""
    with _state.lock:
        _state.login_ip.clear(client_key(request))
