"""FastAPI 앱, CORS, 라우터 등록

담당: ① 백엔드·판정
라우터를 추가할 때는 이 파일에서 한 줄씩만 고쳐요.
"""
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import cors_origin_regex, cors_origins
from app.db.seed import init_db_if_configured
from app.db.session import database_url, db_enabled
from app.services.dates import demo_today
from app.routers.admin import router as admin_router
from app.routers.applications import router as applications_router
from app.routers.chat import router as chat_router
from app.routers.documents import router as documents_router
from app.routers.export import router as export_router
from app.routers.feedback import router as feedback_router
from app.routers.history import router as history_router
from app.routers.internal import router as internal_router
from app.routers.judge import router as judge_router
from app.routers.mock_portal import router as mock_portal_router
from app.routers.notifications import router as notifications_router
from app.routers.profile import router as profile_router
from app.routers.profile_materials import router as profile_materials_router
from app.routers.scholarships import router as scholarships_router
from app.routers.scraps import router as scraps_router



@asynccontextmanager
async def lifespan(_: FastAPI):
    # DATABASE_URL이 있으면 파일 데이터를 DB에 넣고 DB에서 읽는다. 없거나 실패하면 파일로 동작한다.
    init_db_if_configured()
    if os.environ.get("ADMIN_PASSWORD") and not os.environ.get("ADMIN_SECRET"):
        # 서명 키가 따로 없으면 관리자 비밀번호로 토큰에 서명한다. 토큰이 새면 비밀번호를 오프라인으로 대입해 볼 수 있다.
        logging.getLogger(__name__).warning("ADMIN_SECRET이 없어요. 비밀번호와 다른 긴 무작위 값을 설정하세요.")
    yield


app = FastAPI(title="SSA API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_origin_regex=cors_origin_regex(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],  # /chat/counsel 429에서 프론트가 기다릴 초를 읽음
)
app.include_router(mock_portal_router)
app.include_router(judge_router)
app.include_router(chat_router)
app.include_router(documents_router)
app.include_router(scholarships_router)
app.include_router(feedback_router)
app.include_router(history_router)
app.include_router(export_router)
app.include_router(scraps_router)
app.include_router(applications_router)
app.include_router(admin_router)
app.include_router(notifications_router)
app.include_router(profile_router)
app.include_router(profile_materials_router)
app.include_router(internal_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/health/data")
def health_data() -> dict:
    """데이터를 어디서 읽는지. DB 시드가 성공했는지 로그를 보지 않고도 확인할 수 있다."""
    result = {
        "data_source": "db" if db_enabled() else "files",
        "database_configured": database_url() is not None,
    }
    today = demo_today()
    if today:  # 시연 모드일 때만: 시연 기준일(DEMO_TODAY). 프론트의 VITE_DEMO_TODAY와 같은지 여기서 확인한다
        result["demo_today"] = today.isoformat()
    return result
