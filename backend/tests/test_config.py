"""환경변수 설정 테스트 (CORS 허용 주소)

담당: ① 백엔드·판정
"""
from app.config import LOCAL_ORIGINS, cors_origin_regex, cors_origins


def test_default_is_local_only(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    assert cors_origins() == LOCAL_ORIGINS


def test_extra_origins_added_and_normalized(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", " https://ssa.vercel.app/ ,https://ssa.example.com,, https://ssa.vercel.app")
    assert cors_origins() == LOCAL_ORIGINS + ["https://ssa.vercel.app", "https://ssa.example.com"]


def test_local_origin_not_duplicated(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173")
    assert cors_origins() == LOCAL_ORIGINS


def test_regex_optional(monkeypatch):
    monkeypatch.delenv("CORS_ORIGIN_REGEX", raising=False)
    assert cors_origin_regex() is None
    monkeypatch.setenv("CORS_ORIGIN_REGEX", r"https://ssa-.*\.vercel\.app")
    assert cors_origin_regex() == r"https://ssa-.*\.vercel\.app"
