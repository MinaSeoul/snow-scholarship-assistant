"""DB 계층 테스트: 파일에서 읽은 결과와 DB에서 읽은 결과가 같은지

로컬에 Postgres가 없어도 돌도록 SQLite 파일을 쓴다 (JSON 열은 Postgres에서는 JSONB).
DATABASE_URL이 없을 때(기본)는 파일에서 읽는다는 것도 확인한다.

담당: ① 백엔드·판정
"""
import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import init_db_if_configured, seed_from_files
from app.main import app
from app.services import documents, history, mock_portal, scholarships


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


def test_without_database_url_files_are_used(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(True)  # 혹시 켜져 있어도 URL이 없으면 DB를 쓰지 않는다
    try:
        assert session.database_url() is None and not session.db_enabled()
        assert len(scholarships.load_scholarships().items) == len(scholarships.load_scholarships_from_files().items)
    finally:
        session.mark_ready(False)


def test_url_normalization(monkeypatch):
    for given in ("postgres://u:p@h/db", "postgresql://u:p@h/db"):
        monkeypatch.setenv("DATABASE_URL", given)
        assert session.database_url() == "postgresql+psycopg://u:p@h/db"
    monkeypatch.setenv("DATABASE_URL", "")
    assert session.database_url() is None


def test_db_stays_off_until_seed_succeeds(db):
    assert not session.db_enabled()  # URL만 있고 시드 전이면 파일로 읽는다
    assert scholarships.load_scholarships().items == scholarships.load_scholarships_from_files().items


def test_seed_counts_and_enable(db):
    counts = seed_from_files()
    assert counts["scholarships"] == len(scholarships.load_scholarships_from_files().items)
    assert counts["issuers"] == len(documents.load_issuers_from_files().items)
    assert counts["history"] == len(history.load_history_from_csv())
    assert counts["virtual_students"] == len(mock_portal.list_students_from_files())
    assert session.db_enabled()


def test_seed_twice_does_not_duplicate(db):
    first = seed_from_files()
    assert seed_from_files() == first


def test_db_results_equal_file_results(db):
    seed_from_files()
    assert scholarships.load_scholarships().items == scholarships.load_scholarships_from_files().items
    one = scholarships.load_scholarships_from_files().items[0].id
    assert scholarships.get_scholarship(one) == scholarships.get_scholarship_from_files(one)
    assert scholarships.get_scholarship("EX-9999-999") is None
    assert documents.load_issuers().items == documents.load_issuers_from_files().items
    assert history._load_rows() == history.load_history_from_csv()
    assert mock_portal.list_students() == mock_portal.list_students_from_files()
    assert mock_portal.get_student("VS-0001") == mock_portal.get_student_from_files("VS-0001")
    assert mock_portal.get_student("VS-9999") is None


def test_api_answers_identical_in_db_mode(db):
    client = TestClient(app)
    paths = [
        ("/list", {"student_id": "VS-0001"}),
        ("/judge", {"student_id": "VS-0001", "scholarship_id": "EX-2026-022"}),
        ("/dday", {"scholarship_id": "EX-2026-022"}),
        ("/documents", {"scholarship_id": "EX-2026-022"}),
        ("/history", {"scholarship_id": "EX-2026-022"}),
        ("/scholarships/EX-2026-022", {}),
    ]
    before = [client.get(p, params=q).json() for p, q in paths]
    seed_from_files()
    assert session.db_enabled()
    after = [client.get(p, params=q).json() for p, q in paths]
    assert after == before


def test_failed_seed_falls_back_to_files(db, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("db down")

    monkeypatch.setattr("app.db.seed.replace_all", boom)
    init_db_if_configured()  # 예외가 서버 시작을 막지 않는다
    assert not session.db_enabled()
    assert scholarships.load_scholarships().items == scholarships.load_scholarships_from_files().items


def test_read_error_after_seed_falls_back_to_files(db, monkeypatch):
    seed_from_files()
    monkeypatch.setattr("app.db.repository.read_scholarships", lambda engine: (_ for _ in ()).throw(RuntimeError("x")))
    assert scholarships.load_scholarships().items == scholarships.load_scholarships_from_files().items


def test_startup_seeds_when_configured(db):
    with TestClient(app):  # lifespan 실행
        assert session.db_enabled()


def test_health_data_reports_source(db):
    client = TestClient(app)
    assert client.get("/health/data").json() == {"data_source": "files", "database_configured": True}
    seed_from_files()
    assert client.get("/health/data").json() == {"data_source": "db", "database_configured": True}


def test_health_data_without_database_url(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert TestClient(app).get("/health/data").json() == {"data_source": "files", "database_configured": False}
