"""환경변수 읽기

- CORS_ORIGINS       배포한 프론트 주소 (쉼표로 여러 개). 로컬 주소(localhost:5173)는 항상 허용
- CORS_ORIGIN_REGEX  (선택) 정규식으로 허용할 주소. 예: https://ssa-.*\\.vercel\\.app (Vercel 미리보기 주소용)

담당: ① 백엔드·판정
"""
import os

LOCAL_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


def cors_origins() -> list[str]:
    """로컬 주소 + CORS_ORIGINS. 끝의 /는 떼고 중복은 지운다."""
    extra = [o.strip().rstrip("/") for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    origins = list(LOCAL_ORIGINS)
    for origin in extra:
        if origin not in origins:
            origins.append(origin)
    return origins


def cors_origin_regex() -> str | None:
    return os.environ.get("CORS_ORIGIN_REGEX") or None
