"""메일 발송: HTTPS 메일 API (Resend, Brevo)

Render 무료 플랜은 SMTP 포트(25·465·587)로 나가는 연결을 막아서 SMTP(Gmail 등)는 배포 서버에서 쓸 수 없다.
그래서 HTTPS(443)로 호출하는 메일 API를 쓴다. 설정이 없으면 "미설정"으로 답하고 아무것도 보내지 않는다.

환경변수
- MAIL_PROVIDER   resend | brevo (비우면 메일을 보내지 않는다)
- MAIL_API_KEY    메일 서비스의 API 키 (코드·문서에 적지 않는다)
- MAIL_FROM       보내는 주소. 메일 서비스에서 인증한 주소여야 한다
- MAIL_FROM_NAME  보내는 사람 이름 (기본 "SSA 장학 알림")

개인정보: 받는 주소·제목·본문은 로그에 남기지 않는다. 오류 메시지에서도 이메일 주소를 지운다.

담당: ① 백엔드·판정 (메일 문구는 🐰, services/mail_templates.py)
"""
from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from typing import Any, Literal

import httpx

log = logging.getLogger("ssa.mail")

PROVIDERS = ("resend", "brevo")
TIMEOUT_SECONDS = 15.0
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")


@dataclass(frozen=True)
class MailSettings:
    provider: str
    api_key: str
    from_email: str
    from_name: str

    @property
    def configured(self) -> bool:
        return self.provider in PROVIDERS and bool(self.api_key) and bool(self.from_email)


@dataclass
class MailResult:
    status: Literal["sent", "failed", "not_configured"]
    provider: str = ""
    message_id: str | None = None
    error: str | None = None


def mail_settings() -> MailSettings:
    return MailSettings(
        provider=(os.environ.get("MAIL_PROVIDER") or "").strip().lower(),
        api_key=(os.environ.get("MAIL_API_KEY") or "").strip(),
        from_email=(os.environ.get("MAIL_FROM") or "").strip(),
        from_name=(os.environ.get("MAIL_FROM_NAME") or "SSA 장학 알림").strip(),
    )


def _client() -> httpx.Client:
    """테스트가 바꿔 끼울 수 있게 따로 둔다."""
    return httpx.Client(timeout=TIMEOUT_SECONDS)


def _clean(text: str) -> str:
    """오류 메시지에서 이메일 주소를 지우고 짧게 줄인다."""
    return _EMAIL.sub("<email>", " ".join(text.split()))[:160]


def _request(settings: MailSettings, to: str, subject: str, text: str, html: str) -> tuple[str, dict, dict]:
    if settings.provider == "resend":
        return (
            "https://api.resend.com/emails",
            {"Authorization": f"Bearer {settings.api_key}"},
            {"from": f"{settings.from_name} <{settings.from_email}>", "to": [to], "subject": subject, "text": text, "html": html},
        )
    return (  # brevo
        "https://api.brevo.com/v3/smtp/email",
        {"api-key": settings.api_key, "accept": "application/json"},
        {"sender": {"name": settings.from_name, "email": settings.from_email}, "to": [{"email": to}],
         "subject": subject, "textContent": text, "htmlContent": html},
    )


def _message_id(provider: str, body: Any) -> str | None:
    if isinstance(body, dict):
        return str(body.get("id" if provider == "resend" else "messageId") or "") or None
    return None


def send_mail(to: str, subject: str, text: str, html: str) -> MailResult:
    """메일 한 통을 보낸다. 어떤 오류도 밖으로 올리지 않고 결과로 돌려준다."""
    settings = mail_settings()
    if not settings.configured:
        return MailResult("not_configured", settings.provider)
    url, headers, payload = _request(settings, to, subject, text, html)
    try:
        with _client() as client:
            response = client.post(url, headers={**headers, "Content-Type": "application/json"}, json=payload)
    except httpx.HTTPError as exc:
        log.warning("메일 발송 실패(%s): %s", settings.provider, type(exc).__name__)
        return MailResult("failed", settings.provider, error=f"{type(exc).__name__}")
    if response.status_code >= 400:
        try:
            detail = response.json()
            detail = detail.get("message") or detail.get("error") or detail if isinstance(detail, dict) else detail
        except ValueError:
            detail = response.text
        log.warning("메일 발송 실패(%s): HTTP %s", settings.provider, response.status_code)
        return MailResult("failed", settings.provider, error=f"HTTP {response.status_code}: {_clean(str(detail))}")
    try:
        body = response.json()
    except ValueError:
        body = None
    return MailResult("sent", settings.provider, message_id=_message_id(settings.provider, body))
