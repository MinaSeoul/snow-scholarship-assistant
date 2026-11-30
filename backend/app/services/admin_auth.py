"""관리자 로그인과 토큰 (시연용 최소 보호)

- 환경변수 ADMIN_PASSWORD가 있어야 관리자 기능이 켜진다. 없으면 AdminAuthDisabled (API는 503).
- ADMIN_ID(기본 AD-0001)와 비밀번호가 맞으면 서명된 토큰을 준다. 서명 키는 ADMIN_SECRET(없으면 ADMIN_PASSWORD).
- 토큰은 12시간 뒤 만료된다. 서버에는 세션을 저장하지 않는다.
- 가상 포털(학생)과 달리 관리자 API는 이 토큰이 없으면 열리지 않는다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import hashlib
import hmac
import os
import time

DEFAULT_ADMIN_ID = "AD-0001"
TOKEN_TTL_SECONDS = 12 * 60 * 60


class AdminAuthDisabled(RuntimeError):
    """ADMIN_PASSWORD가 설정되지 않아 관리자 기능을 쓸 수 없다."""


def _password() -> str:
    value = os.environ.get("ADMIN_PASSWORD", "")
    if not value:
        raise AdminAuthDisabled("관리자 계정이 설정되지 않았어요 (ADMIN_PASSWORD)")
    return value


def admin_id() -> str:
    return (os.environ.get("ADMIN_ID") or DEFAULT_ADMIN_ID).strip()


def _secret() -> bytes:
    return (os.environ.get("ADMIN_SECRET") or _password()).encode("utf-8")


def _sign(payload: str) -> str:
    return hmac.new(_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()


def check_login(given_id: str, given_password: str) -> bool:
    expected_password = _password()
    id_ok = hmac.compare_digest(given_id.strip().upper().encode(), admin_id().upper().encode())
    password_ok = hmac.compare_digest(given_password.encode(), expected_password.encode())
    return id_ok and password_ok


def issue_token(now: float | None = None) -> tuple[str, int]:
    """(토큰, 만료 시각 epoch초)"""
    expires = int((now if now is not None else time.time()) + TOKEN_TTL_SECONDS)
    payload = f"{admin_id()}.{expires}"
    return f"{payload}.{_sign(payload)}", expires


def verify_token(token: str, now: float | None = None) -> bool:
    try:
        who, expires, signature = token.rsplit(".", 2)
        expires_at = int(expires)
    except ValueError:
        return False
    if not hmac.compare_digest(signature, _sign(f"{who}.{expires_at}")):
        return False
    return expires_at > (now if now is not None else time.time()) and who == admin_id()
