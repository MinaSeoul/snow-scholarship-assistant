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

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.services import deadline_alerts, mail
from app.services.dates import demo_today, now_kst
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship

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
    if demo_today() is not None:
        # 시연 모드에서는 '오늘'이 실제 날짜가 아니라서 실제 메일을 보내지 않는다 (알림함 알림은 화면을 열 때 만들어진다)
        raise HTTPException(status_code=409, detail="시연 모드(DEMO_TODAY)에서는 마감 알림 메일을 보내지 않아요")
    result = deadline_alerts.run_daily()
    return RunResponse(
        alerts_created=result["alerts_created"], mail=MailCounts(**result["mail"]),
        mail_configured=mail.mail_settings().configured,
    )


# ---------- 시연 직전 초기화 ----------

DEMO_STUDENT = "VS-0001"
DEMO_AWARD_SCHOLARSHIP = "IN-2026-004"
# 다른 학생들이 '나의 장학금'에서 수혜 확정을 입력해 둔 기록 (관리자 수혜 학생 CSV에 '학생 입력'으로 보인다)
# 인석장학금(EX-2026-024): 11/26 마감, 학기당 200만 원
DEMO_AWARDED = [
    {"student_id": "VS-0006", "scholarship_id": "EX-2026-024", "amount": 2000000,
     "applied_at": "2026-11-19T21:14:00+09:00", "result_at": "2026-11-27T19:42:00+09:00"},
    {"student_id": "VS-0007", "scholarship_id": "EX-2026-024", "amount": 2000000,
     "applied_at": "2026-11-20T13:05:00+09:00", "result_at": "2026-11-27T21:08:00+09:00"},
    {"student_id": "VS-0010", "scholarship_id": "EX-2026-024", "amount": 2000000,
     "applied_at": "2026-11-21T10:37:00+09:00", "result_at": "2026-11-27T23:16:00+09:00"},
]  # 결과 발표(11/27)가 지난 공고 → 시연 기준일 11/28에 수혜 여부 알림이 뜬다 (눈송이가 지원할 수 있는 공고)


class DemoResetRequest(BaseModel):
    student_id: str = Field(default=DEMO_STUDENT, description="지원 준비 중 1건을 넣을 시연 학생")
    scholarship_id: str = Field(default=DEMO_AWARD_SCHOLARSHIP, description="결과 발표가 지난 공고 (수혜 여부 알림 시연용)")
    admin_history: bool = Field(default=True, description="공고별 관리자 수정 내역·마지막 확인 시각을 시연 기준일에 맞춰 다시 넣기")


class DemoResetResponse(BaseModel):
    demo_today: str
    cleared: dict[str, int] = Field(description="비운 기록 수 (applications, scraps, notifications, deadline_alerts)")
    student_id: str
    scholarship_id: str
    admin_history: int = Field(default=0, description="넣은 관리자 수정 내역 줄 수 (admin_history=false면 0)")


@router.post("/demo/reset", response_model=DemoResetResponse)
def reset_demo(body: DemoResetRequest | None = None, x_cron_token: str | None = Header(default=None)) -> DemoResetResponse:
    """시연 직전 초기화. 시연 모드(DEMO_TODAY)에서만 동작한다 (실제 운영 데이터를 실수로 지우지 않게).

    테스트로 쌓인 지원·수혜 기록, 관심 공고, 알림함, 마감 알림 기록을 비우고, 다른 학생들의 수혜 확정 입력(DEMO_AWARDED)을 넣고,
    시연 학생에게 '결과 발표가 지난 공고'를 지원 준비 중으로 1건 넣는다. 학생이 알림함을 열면 수혜 여부 알림이 생긴다.
    admin_history가 true면 공고별 관리자 수정 내역(등록 → 검수 수정 → 승인)을 기준일 전 시각으로 다시 넣는다
    (리허설 중에 관리자가 한 수정·승인은 지워진다. 관리자가 직접 등록한 공고는 그대로).
    """
    _require_cron_token(x_cron_token)
    today = demo_today()
    if today is None:
        raise HTTPException(status_code=409, detail="시연 모드(DEMO_TODAY)일 때만 초기화할 수 있어요")
    engine = get_engine()
    if engine is None or not db_enabled():
        raise HTTPException(status_code=503, detail="초기화는 DB가 필요해요")
    body = body or DemoResetRequest()
    if get_student(body.student_id) is None:
        raise HTTPException(status_code=404, detail="가상 학생을 찾을 수 없습니다.")
    if get_scholarship(body.scholarship_id) is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    awarded = [a for a in DEMO_AWARDED if a["student_id"] != body.student_id and get_student(a["student_id"]) is not None]
    cleared = repository.reset_demo_state(engine, body.student_id, body.scholarship_id, now_kst().isoformat(timespec="seconds"),
                                          awarded)
    history = 0
    if body.admin_history:
        from app.services.demo_admin import seed_admin_history
        from app.services.scholarships import load_base_scholarships

        history = seed_admin_history(engine, today, load_base_scholarships())
    return DemoResetResponse(demo_today=today.isoformat(), cleared=cleared, student_id=body.student_id,
                             scholarship_id=body.scholarship_id, admin_history=history)
