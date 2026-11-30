"""/scraps (관심 공고) 테스트

DB가 필요한 기능이라 SQLite 파일 DB로 돌린다 (test_db_layer와 같은 방식).
담당: ① 백엔드·판정
"""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import cors_origins
from app.db import repository, session
from app.db.seed import seed_from_files
from app.main import app
from app.services import mock_portal, scholarships
from app.services import scraps as scraps_service

client = TestClient(app)
KST = timezone(timedelta(hours=9))

STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
IDS = [s.id for s in scholarships.load_scholarships_from_files().items]
S1, S2 = STUDENTS[0], STUDENTS[1]
A, B, C = IDS[0], IDS[1], IDS[2]


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def clock(monkeypatch):
    """저장 시각을 테스트가 정한다. clock.set(분)으로 2026-11-30 12:00 + 분."""
    state = {"minutes": 0}

    def fake_now():
        return datetime(2026, 11, 30, 12, 0, tzinfo=KST) + timedelta(minutes=state["minutes"])

    monkeypatch.setattr(scraps_service, "now_kst", fake_now)

    class Clock:
        def set(self, minutes: int) -> None:
            state["minutes"] = minutes

    return Clock()


def put(student, sid):
    return client.put(f"/scraps/{sid}", params={"student_id": student})


def get(student):
    return client.get("/scraps", params={"student_id": student})


# ---------- DB가 없을 때 ----------

def test_without_db_all_endpoints_return_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    for response in (get(S1), put(S1, A), client.delete(f"/scraps/{A}", params={"student_id": S1})):
        assert response.status_code == 503
        assert "DB" in response.json()["detail"]


# ---------- 저장·조회·삭제 ----------

def test_empty_list(db):
    body = get(S1).json()
    assert body == {"student_id": S1, "count": 0, "items": []}


def test_put_then_get_then_delete(db, clock):
    saved = put(S1, A)
    assert saved.status_code == 200
    assert saved.json() == {"scholarship_id": A, "scraped": True, "scraped_at": "2026-11-30T12:00:00+09:00"}

    body = get(S1).json()
    assert body["count"] == 1
    entry = body["items"][0]
    assert entry["scholarship_id"] == A and entry["scraped_at"] == "2026-11-30T12:00:00+09:00"
    assert entry["item"]["scholarship_id"] == A

    removed = client.delete(f"/scraps/{A}", params={"student_id": S1})
    assert removed.status_code == 200
    assert removed.json() == {"scholarship_id": A, "scraped": False, "scraped_at": None}
    assert get(S1).json()["count"] == 0


def test_item_matches_list_entry(db):
    put(S1, A)
    from_scraps = get(S1).json()["items"][0]["item"]
    from_list = next(i for i in client.get("/list", params={"student_id": S1}).json()["items"] if i["scholarship_id"] == A)
    assert from_scraps == from_list


def test_newest_first_and_ties_by_id(db, clock):
    clock.set(0)
    put(S1, B)
    clock.set(5)
    put(S1, A)
    clock.set(5)
    put(S1, C)
    order = [e["scholarship_id"] for e in get(S1).json()["items"]]
    assert order == sorted([A, C]) + [B]  # 5분에 저장한 둘이 먼저(공고 id 순), 0분의 B가 마지막


def test_put_twice_is_idempotent_and_keeps_first_time(db, clock):
    clock.set(0)
    first = put(S1, A).json()["scraped_at"]
    clock.set(30)
    second = put(S1, A)
    assert second.status_code == 200 and second.json()["scraped_at"] == first
    assert get(S1).json()["count"] == 1


def test_delete_when_not_saved_is_ok(db):
    response = client.delete(f"/scraps/{A}", params={"student_id": S1})
    assert response.status_code == 200 and response.json()["scraped"] is False


def test_students_are_separate(db):
    put(S1, A)
    put(S2, B)
    assert [e["scholarship_id"] for e in get(S1).json()["items"]] == [A]
    assert [e["scholarship_id"] for e in get(S2).json()["items"]] == [B]
    client.delete(f"/scraps/{A}", params={"student_id": S2})  # 다른 학생의 삭제는 영향이 없다
    assert get(S1).json()["count"] == 1


# ---------- 오류 ----------

def test_unknown_student_is_404_everywhere(db):
    assert get("NOPE").status_code == 404
    assert put("NOPE", A).status_code == 404
    assert client.delete(f"/scraps/{A}", params={"student_id": "NOPE"}).status_code == 404


def test_put_unknown_scholarship_is_404(db):
    assert put(S1, "EX-9999-999").status_code == 404
    assert get(S1).json()["count"] == 0


def test_bad_scholarship_id_is_422(db):
    assert client.put("/scraps/a b", params={"student_id": S1}).status_code == 422
    assert client.put("/scraps/" + "x" * 65, params={"student_id": S1}).status_code == 422


def test_missing_student_id_is_422(db):
    assert client.get("/scraps").status_code == 422


# ---------- 공고가 사라진 경우, 시드 이후 ----------

def test_scrap_of_missing_scholarship_shows_null_item_and_can_be_removed(db):
    repository.add_scrap(session.get_engine(), S1, "EX-9999-999", "2026-11-30T12:00:00+09:00")
    body = get(S1).json()
    assert body["count"] == 1
    assert body["items"][0]["scholarship_id"] == "EX-9999-999" and body["items"][0]["item"] is None
    assert client.delete("/scraps/EX-9999-999", params={"student_id": S1}).status_code == 200
    assert get(S1).json()["count"] == 0


def test_scraps_survive_reseed(db):
    put(S1, A)
    seed_from_files()  # 서버를 다시 시작할 때와 같다: 4개 테이블은 지우고 다시 넣는다
    assert [e["scholarship_id"] for e in get(S1).json()["items"]] == [A]


# ---------- 브라우저(CORS) ----------

@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_cors_preflight_allows_put_and_delete(method):
    origin = cors_origins()[0]
    response = client.options(
        f"/scraps/{A}",
        headers={"Origin": origin, "Access-Control-Request-Method": method},
    )
    assert response.status_code == 200
    assert method in response.headers["access-control-allow-methods"]
