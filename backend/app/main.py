"""FastAPI 앱, CORS, 라우터 등록

담당: ① 백엔드·판정
라우터를 추가할 때는 이 파일에서 한 줄씩만 고쳐요.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import cors_origin_regex, cors_origins
from app.routers.chat import router as chat_router
from app.routers.documents import router as documents_router
from app.routers.feedback import router as feedback_router
from app.routers.history import router as history_router
from app.routers.judge import router as judge_router
from app.routers.mock_portal import router as mock_portal_router
from app.routers.scholarships import router as scholarships_router

app = FastAPI(title="SSA API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins(),
    allow_origin_regex=cors_origin_regex(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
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


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
