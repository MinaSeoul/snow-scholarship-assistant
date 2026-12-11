"""/applications (나의 장학금: 지원중·수혜 여부) 테스트

DB가 필요한 기능이라 SQLite 파일 DB로 돌린다 (test_scraps와 같은 방식).
담당: ② 학생 화면 (나의 장학금)
"""
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.models import ScholarshipHistoryItem
from app.services import applications, mock_portal, recipients, scholarships
from app.services.scholarships import get_scholarship

client = TestClient(app)
KST = timezone(timedelta(hours=9))

STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
NOTICES = scholarships.load_scholarships_from_files().items
IDS = [s.id for s in NOTICES]
S1, S2 = STUDENTS[0], STUDENTS[1]
A, B = IDS[0], IDS[1]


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
    """지금 시각을 테스트가 정한다. clock.set(datetime)."""
    state = {"now": datetime(2026, 11, 30, 12, 0, tzinfo=KST)}
    monkeypatch.setattr(applications, "now_kst", lambda: state["now"])

    class Clock:
        def set(self, value: datetime) -> None:
            state["now"] = value

    return Clock()


def params(student=S1):
    return {"student_id": student}


def apply(sid, student=S1):
    return client.put(f"/applications/{sid}", params=params(student))


def patch(sid, body, student=S1):
    return client.patch(f"/applications/{sid}", params=params(student), json=body)


def cancel(sid, student=S1):
    return client.delete(f"/applications/{sid}", params=params(student))


def listed(student=S1):
    return client.get("/applications", params=params(student)).json()


def saved(student=S1):
    return [e["scholarship_id"] for e in client.get("/scraps", params=params(student)).json()["items"]]


# ---------- DB가 없을 때 ----------

def test_without_db_endpoints_return_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    for response in (client.get("/applications", params=params()), apply(A), cancel(A), patch(A, {"status": "awarded"})):
        assert response.status_code == 503


# ---------- 지원 시작·취소 ----------

def test_apply_directly_without_saving(db, clock):
    res = apply(A)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "applying" and body["alert_enabled"] is True and body["from_scrap"] is False
    assert body["applied_at"] == "2026-11-30T12:00:00+09:00"
    entry = listed()["items"][0]
    assert entry["scholarship_id"] == A and entry["item"]["scholarship_id"] == A
    assert saved() == []


def test_applying_moves_a_saved_notice_and_cancel_brings_it_back(db, clock):
    client.put(f"/scraps/{A}", params=params(), json={"alert_enabled": False})
    first_saved = client.get("/scraps", params=params()).json()["items"][0]["scraped_at"]
    assert apply(A).json()["from_scrap"] is True
    assert saved() == []  # 관심 공고에서 빠짐

    res = cancel(A)
    assert res.json() == {"scholarship_id": A, "status": None, "restored_to_saved": True}
    back = client.get("/scraps", params=params()).json()["items"][0]
    assert back["scholarship_id"] == A and back["scraped_at"] == first_saved and back["alert_enabled"] is False
    assert listed()["count"] == 0


def test_cancel_of_a_direct_application_leaves_nothing(db):
    apply(A)
    assert cancel(A).json()["restored_to_saved"] is False
    assert saved() == [] and listed()["count"] == 0
    assert cancel(A).status_code == 200  # 없어도 같은 결과


def test_apply_twice_is_idempotent(db, clock):
    first = apply(A).json()
    clock.set(datetime(2026, 12, 1, tzinfo=KST))
    assert apply(A).json()["applied_at"] == first["applied_at"]
    assert listed()["count"] == 1


def test_unknown_notice_and_student(db):
    assert apply("NONE-1").status_code == 404
    assert client.get("/applications", params={"student_id": "VS-9999"}).status_code == 404
    assert patch(A, {"status": "awarded"}).status_code == 404  # 지원하지 않은 공고
    assert patch(A, {}).status_code == 422


def test_single_state(db):
    assert client.get(f"/applications/{A}", params=params()).json()["status"] is None
    apply(A)
    assert client.get(f"/applications/{A}", params=params()).json()["status"] == "applying"


# ---------- 결과 입력 ----------

def test_award_with_amount_then_undo(db):
    apply(A)
    res = patch(A, {"status": "awarded", "amount": 1500000})
    assert res.json()["status"] == "awarded" and res.json()["amount"] == 1500000 and res.json()["result_at"]
    assert res.json()["ask_due"] is False
    undo = patch(A, {"status": "applying"}).json()
    assert undo["status"] == "applying" and undo["amount"] is None and undo["result_at"] is None


def test_not_awarded_drops_the_amount(db):
    apply(A)
    assert patch(A, {"status": "not_awarded", "amount": 100}).json()["amount"] is None


def test_negative_amount_is_rejected(db):
    apply(A)
    assert patch(A, {"status": "awarded", "amount": -1}).status_code == 422


def test_alert_toggle(db):
    apply(A)
    assert patch(A, {"alert_enabled": False}).json()["alert_enabled"] is False


def test_other_students_are_separate(db):
    apply(A)
    assert listed(S2)["count"] == 0


# ---------- 수혜 여부를 묻는 날 ----------

def _notice(**update):
    return NOTICES[0].model_copy(update=update)


def test_ask_after_the_announcement():
    n = _notice(announce_at=date(2027, 1, 10))
    assert applications.ask_from(n, "2026-12-01T10:00:00+09:00") == date(2027, 1, 11)
    assert applications.ask_basis(n) == "announce"


def test_ask_30_days_after_the_last_deadline():
    deadlines = NOTICES[0].deadlines.model_copy(update={
        "school": datetime(2026, 12, 5, 23, 59, tzinfo=KST), "foundation": datetime(2026, 12, 20, 18, 0, tzinfo=KST),
    })
    n = _notice(announce_at=None, rolling=False, deadlines=deadlines)
    assert applications.ask_from(n, "2026-12-01T10:00:00+09:00") == date(2027, 1, 19)
    assert applications.ask_basis(n) == "deadline"


def test_ask_30_days_after_applying_for_rolling_or_no_deadline():
    rolling = _notice(announce_at=None, rolling=True)
    empty = _notice(announce_at=None, rolling=False, deadlines=NOTICES[0].deadlines.model_copy(update={"school": None, "foundation": None}))
    for n in (rolling, empty, None):
        assert applications.ask_from(n, "2026-12-01T10:00:00+09:00") == date(2026, 12, 31)


def _inbox(student=S1):
    return client.get("/notifications", params=params(student)).json()["items"]


def _award_checks(student=S1):
    return [n for n in _inbox(student) if n["kind"] == "award_check"]


def test_award_check_arrives_once_on_the_day(db, clock):
    apply(A)
    first = applications.ask_from(get_scholarship(A), "2026-11-30T12:00:00+09:00")
    clock.set(datetime.combine(first - timedelta(days=1), datetime.min.time(), KST).replace(hour=9))
    assert _award_checks() == []

    clock.set(datetime.combine(first, datetime.min.time(), KST).replace(hour=9))
    checks = _award_checks()
    assert len(checks) == 1
    assert checks[0]["scholarship_id"] == A and checks[0]["title"].startswith("수혜 결과를 알려 주세요")
    assert checks[0]["data"]["ask_from"] == first.isoformat()
    assert len(_award_checks()) == 1  # 다시 열어도 한 번만


def test_answering_marks_the_check_read_and_stops_new_ones(db, clock):
    apply(A)
    first = applications.ask_from(get_scholarship(A), "2026-11-30T12:00:00+09:00")
    clock.set(datetime.combine(first, datetime.min.time(), KST).replace(hour=9))
    assert _award_checks()[0]["read_at"] is None
    patch(A, {"status": "awarded", "amount": 500000})
    assert _award_checks()[0]["read_at"] is not None


def test_no_check_for_answered_or_cancelled(db, clock):
    apply(A)
    patch(A, {"status": "not_awarded"})
    apply(B)
    cancel(B)
    clock.set(datetime(2028, 1, 1, 9, tzinfo=KST))
    assert _award_checks() == []


# ---------- 마감 알림·변경 알림 대상 ----------

def test_applying_notices_are_alert_targets(db):
    from app.db import repository
    engine = session.get_engine()
    apply(A)
    assert (S1, A) in repository.read_alert_scraps(engine, S1)
    assert S1 in repository.read_scrapers(engine, A)
    patch(A, {"alert_enabled": False})
    assert (S1, A) not in repository.read_alert_scraps(engine, S1)
    patch(A, {"alert_enabled": True, "status": "awarded"})
    assert (S1, A) not in repository.read_alert_scraps(engine, S1)  # 결과가 나온 공고는 알리지 않음
    assert S1 not in repository.read_scrapers(engine, A)


# ---------- 관리자 수혜 학생 CSV ----------

def test_awarded_students_join_the_recipient_csv(db, monkeypatch):
    base = next(s for s in NOTICES if s.id == A)
    portal = {r.student_id for r in recipients.list_recipients(base)}
    student = next(s for s in STUDENTS if s not in portal)
    apply(A, student)
    assert student not in {r.student_id for r in recipients.list_recipients(base)}  # 지원중은 아직 아님
    patch(A, {"status": "awarded", "amount": 700000}, student)
    rows = {r.student_id: r for r in recipients.list_recipients(base)}
    assert rows[student].amount == 700000
    assert rows[student].source == "학생 입력"
    assert all(r.source == "포털" for sid, r in rows.items() if sid != student)
    assert rows[student].name == mock_portal.get_student(student).display_name
    patch(A, {"status": "not_awarded"}, student)
    assert student not in {r.student_id for r in recipients.list_recipients(base)}


def test_reported_amount_fills_a_missing_portal_amount(db, monkeypatch):
    base = next(s for s in NOTICES if s.id == A)
    monkeypatch.setattr(recipients, "list_students", lambda: [
        mock_portal.get_student(S1).model_copy(update={"scholarship_history": [
            ScholarshipHistoryItem(
                scholarship_name=base.name, scholarship_id=A, benefit_type="등록금", semester="2026-2", amount=None)
        ]})
    ])
    apply(A)
    patch(A, {"status": "awarded", "amount": 300000})
    rows = recipients.list_recipients(base)
    assert [(r.student_id, r.amount, r.source) for r in rows] == [(S1, 300000, "포털 (금액은 학생 입력)")]
