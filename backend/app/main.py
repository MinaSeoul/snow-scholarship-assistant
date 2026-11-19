"""FastAPI 앱, CORS, 라우터 등록

담당: ① 백엔드·판정
라우터를 추가할 때는 이 파일에서 한 줄씩만 고쳐요.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.chat import router as chat_router
from app.routers.judge import router as judge_router
from app.routers.mock_portal import router as mock_portal_router

app = FastAPI(title="SSA API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)
app.include_router(mock_portal_router)
app.include_router(judge_router)
app.include_router(chat_router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
