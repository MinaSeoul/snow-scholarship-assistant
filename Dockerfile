# 백엔드(FastAPI) 배포용 이미지. 저장소 루트에서 빌드해요: docker build -t ssa-api .
# 판정·리스트가 data/ 폴더의 JSON을 읽기 때문에 backend와 data를 같이 넣어요.
# 코드는 /app/backend 에서 그대로 실행해요 (data 경로를 파일 위치 기준으로 찾으므로 pip install -e 사용).
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY backend ./backend
COPY data ./data
COPY pipeline/prompts ./pipeline/prompts

RUN pip install -e ./backend

RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

WORKDIR /app/backend

# Render 등은 PORT 환경변수로 포트를 알려줘요. 없으면 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
