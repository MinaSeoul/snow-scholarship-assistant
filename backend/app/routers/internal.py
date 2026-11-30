"""/internal (외부 스케줄러가 부르는 작업)

하루 1회 호출로 마감 알림을 만들고 메일을 보낸다. 무료 서버에는 믿을 만한 예약 작업이 없어서
외부 무료 서비스(cron-job.org 등)가 이 주소를 부르게 한다. 환경변수 CRON_TOKEN을 `X-Cron-Token` 헤더로 보내야 한다.
호출은 몇 번 해도 안전하다 (같은 알림은 한 번만 만들고, 이미 보낸 메일은 다시 보내지 않는다).

담당: ① 백엔드·판정
"""
import hmac
import os

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.db.session import db_enabled
from app.services import deadline_alerts, mail

router = APIRouter(prefix="/internal", tags=["internal"])


class MailCounts(BaseModel):
    sent: int
    failed: int
    skipped: int
    not_configured: int = Field(description="메일 설정이 없어서 보내지 못하고 대기 중인 수")


class RunResponse(BaseModel):
    alerts_created: int = Field(description="이번에 새로 만든 알림함 알림 수")
    mail: MailCounts
    mail_configured: bool


def _require_cron_token(token: str | None) -> None:
    expected = os.environ.get("CRON_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=503, detail="CRON_TOKEN이 설정되지 않았어요")
    if not token or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="올바른 토큰이 필요해요")


@router.post("/deadline-alerts/run", response_model=RunResponse)
def run_deadline_alerts(x_cron_token: str | None = Header(default=None)) -> RunResponse:
    """알림을 켠 모든 관심 공고의 마감 알림을 만들고 대기 중인 메일을 보낸다."""
    _require_cron_token(x_cron_token)
    if not db_enabled():
        raise HTTPException(status_code=503, detail="마감 알림은 DB가 필요해요")
    result = deadline_alerts.run_daily()
    return RunResponse(
        alerts_created=result["alerts_created"], mail=MailCounts(**result["mail"]),
        mail_configured=mail.mail_settings().configured,
    )
