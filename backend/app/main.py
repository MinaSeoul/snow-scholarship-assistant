"""FastAPI 앱, CORS, 라우터 등록

담당: ① 백엔드·판정
라우터를 추가할 때는 이 파일에서 한 줄씩만 고쳐요.
"""
from fastapi import FastAPI

app = FastAPI(title="SSA API")


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
