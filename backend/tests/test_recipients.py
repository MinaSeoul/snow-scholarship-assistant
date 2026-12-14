import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.models import ScholarshipHistoryItem
from app.services import recipients
from app.services.mock_portal import list_students_from_files
from app.services.scholarships import load_scholarships_from_files

client = TestClient(app)
NOTICES = {s.id: s for s in load_scholarships_from_files().items}


@pytest.fixture()
def auth(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", "test-pass-123")
    for name in ("ADMIN_ID", "ADMIN_SECRET"):
        monkeypatch.delenv(name, raising=False)
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": "test-pass-123"}).json()["token"]
    yield {"Authorization": f"Bearer {token}"}
    session.mark_ready(False)
    session._engine_for.cache_clear()


def _students(monkeypatch, *items):
    student = list_students_from_files()[0].model_copy(update={"scholarship_history": [
        ScholarshipHistoryItem(benefit_type="등록금", semester="2026-2", **item) for item in items
    ]})
    unknown = list_students_from_files()[1].model_copy(update={"scholarship_history": None})
    monkeypatch.setattr(recipients, "list_students", lambda: [student, unknown])
    monkeypatch.setattr(recipients, "load_base_scholarships", lambda: list(NOTICES.values()))


def test_matches_by_id(monkeypatch):
    _students(monkeypatch, {"scholarship_name": "다른 이름", "scholarship_id": "IN-2026-002", "amount": 500000})
    assert [r.amount for r in recipients.list_recipients(NOTICES["IN-2026-002"])] == [500000]
    assert recipients.list_recipients(NOTICES["IN-2026-003"]) == []


def test_matches_by_unique_name_only(monkeypatch):
    _students(monkeypatch, {"scholarship_name": "SOS장학금"}, {"scholarship_name": NOTICES["IN-2026-002"].name})
    assert len(recipients.list_recipients(NOTICES["EX-2026-003"])) == 1
    assert recipients.list_recipients(NOTICES["IN-2026-002"]) == []


def test_csv_format():
    data = recipients.to_csv([
        recipients.Recipient(name="=1+1", student_id="VS-0001", amount=None),
        recipients.Recipient(name="가, 나", student_id="VS-0002", amount=1000000),
    ])
    assert data.startswith(b"\xef\xbb\xbf")
    assert data.decode("utf-8-sig").splitlines() == ["이름,학번,금액,출처", "'=1+1,VS-0001,,포털", '"가, 나",VS-0002,1000000,포털']


def test_api(auth):
    path = "/admin/scholarships/EX-2026-008"
    assert client.get(f"{path}/recipients.csv").status_code == 401
    detail = client.get(path, headers=auth).json()
    res = client.get(f"{path}/recipients.csv", headers=auth)
    rows = res.content.decode("utf-8-sig").splitlines()
    assert res.headers["content-type"].startswith("text/csv")
    assert detail["recipient_count"] == len(rows) - 1 == 1
    assert rows[0] == "이름,학번,금액,출처"
    assert "김서윤,2513087,1000000,포털" in rows  # 학번은 화면용 학번(student_number)
    assert client.get("/admin/scholarships/NONE/recipients.csv", headers=auth).status_code == 404
