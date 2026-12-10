"""학생에게 보이는 "마지막 확인 시각"(last_verified_at)과 "변경됨 시각"(changed_at) 테스트

/scholarships/{id}, /list, /scraps의 item에 같은 값이 나온다. 승인할 때 갱신되고, 내용이 바뀐 승인만 changed_at을 갱신한다.
공유 모델(Scholarship)은 바꾸지 않고 응답에서만 더한다.

담당: ① 백엔드·판정
"""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.db import repository, session
from app.db.seed import seed_from_files
from app.main import app
from app.models import Scholarship
from app.services import admin as admin_service
from app.services import mock_portal, scholarships
from app.services.admin_edits import fields_from_scholarship
from app.services.verification import verification_for
from tests.scholarship_factory import cond, make

client = TestClient(app)
KST = timezone(timedelta(hours=9))

SID = "EX-2026-025"
OTHER = "IN-2026-004"
S1 = mock_portal.list_students_from_files()[0].student_id
BASE = {s.id: s for s in scholarships.load_scholarships_from_files().items}
REVIEW_DATE = BASE[SID].review.reviewed_at.isoformat()
PASSWORD = "test-pass-123"


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def auth(db):
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": PASSWORD}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def fields_of(**changes) -> dict:
    data = fields_from_scholarship(BASE[SID]).model_dump()
    data.update(changes)
    return data


def approve(auth, data: dict | None = None):
    if data is not None:
        assert client.put(f"/admin/scholarships/{SID}/draft", json=data, headers=auth).status_code == 200
    assert client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth).status_code == 200


def detail(scholarship_id: str = SID) -> dict:
    return client.get(f"/scholarships/{scholarship_id}").json()


def list_item(scholarship_id: str = SID) -> dict:
    items = client.get("/list", params={"student_id": S1}).json()["items"]
    return next(i for i in items if i["scholarship_id"] == scholarship_id)


def times(body: dict) -> tuple:
    return body["last_verified_at"], body["changed_at"]


class Clock:
    """관리자 작업이 쓰는 '지금'(UTC)을 정한다. 한 작업이 시각을 여러 번 부르므로 set으로 바꿀 때까지 같은 값이다."""

    def __init__(self, monkeypatch, stamp: str):
        self.stamp = stamp
        monkeypatch.setattr(admin_service, "_now", lambda: self.stamp)

    def set(self, stamp: str) -> None:
        self.stamp = stamp


def clock(monkeypatch, stamp: str) -> Clock:
    return Clock(monkeypatch, stamp)


# ---------- 처음 상태: 공고 검수일 ----------

def test_a_notice_nobody_edited_shows_its_review_date(db):
    assert times(detail()) == (REVIEW_DATE, None)
    assert times(list_item()) == (REVIEW_DATE, None)


def test_scraps_item_carries_the_same_values(db):
    client.put(f"/scraps/{SID}", params={"student_id": S1})
    entry = client.get("/scraps", params={"student_id": S1}).json()["items"][0]
    assert times(entry["item"]) == (REVIEW_DATE, None)


def test_without_a_database_the_review_date_is_used(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    assert times(detail()) == (REVIEW_DATE, None)
    assert times(list_item()) == (REVIEW_DATE, None)


def test_every_real_notice_has_a_review_date_in_the_list(db):
    items = client.get("/list", params={"student_id": S1}).json()["items"]
    assert len(items) == len(BASE) and all(i["last_verified_at"] and i["changed_at"] is None for i in items)


# ---------- 승인할 때 갱신 ----------

def test_approving_a_change_sets_both_times_in_korea_time(db, auth, monkeypatch):
    clock(monkeypatch, "2026-12-01T05:30:00+00:00")
    approve(auth, fields_of(quota="30명"))
    assert times(detail()) == ("2026-12-01T14:30:00+09:00", "2026-12-01T14:30:00+09:00")
    assert times(list_item()) == ("2026-12-01T14:30:00+09:00", "2026-12-01T14:30:00+09:00")


def test_real_approval_time_is_recent(db, auth):
    approve(auth, fields_of(quota="30명"))
    last, changed = times(detail())
    assert last == changed and last.endswith("+09:00")
    assert abs(datetime.now(KST) - datetime.fromisoformat(last)) < timedelta(minutes=2)


def test_approving_without_a_change_updates_only_the_verified_time(db, auth, monkeypatch):
    clock(monkeypatch, "2026-12-01T05:30:00+00:00")
    approve(auth)  # 확인만 한 승인
    assert times(detail()) == ("2026-12-01T14:30:00+09:00", None)


def test_a_later_check_keeps_the_last_change_time(db, auth, monkeypatch):
    now = clock(monkeypatch, "2026-12-01T05:30:00+00:00")
    approve(auth, fields_of(quota="30명"))
    now.set("2026-12-03T01:00:00+00:00")
    approve(auth)  # 바뀐 것 없이 다시 확인
    assert times(detail()) == ("2026-12-03T10:00:00+09:00", "2026-12-01T14:30:00+09:00")


def test_another_change_moves_the_change_time(db, auth, monkeypatch):
    now = clock(monkeypatch, "2026-12-01T05:30:00+00:00")
    approve(auth, fields_of(quota="30명"))
    now.set("2026-12-03T01:00:00+00:00")
    approve(auth, fields_of(quota="40명"))
    assert times(detail()) == ("2026-12-03T10:00:00+09:00", "2026-12-03T10:00:00+09:00")


def test_a_draft_does_not_change_what_students_see(db, auth):
    client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(quota="30명"), headers=auth)
    assert times(detail()) == (REVIEW_DATE, None) and times(list_item()) == (REVIEW_DATE, None)


def test_discarding_a_draft_changes_nothing(db, auth):
    client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(quota="30명"), headers=auth)
    client.post(f"/admin/scholarships/{SID}/discard", headers=auth)
    assert times(detail()) == (REVIEW_DATE, None)


def test_flagging_hides_the_notice_and_a_new_approval_brings_back_a_fresh_time(db, auth, monkeypatch):
    clock(monkeypatch, "2026-12-01T05:30:00+00:00")
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    assert client.get(f"/scholarships/{SID}").status_code == 404
    approve(auth)
    assert times(detail()) == ("2026-12-01T14:30:00+09:00", None)


def test_editing_one_notice_does_not_touch_another(db, auth):
    approve(auth, fields_of(quota="30명"))
    assert times(detail(OTHER)) == (BASE[OTHER].review.reviewed_at.isoformat(), None)
    assert times(list_item(OTHER)) == (BASE[OTHER].review.reviewed_at.isoformat(), None)


def test_all_student_endpoints_agree(db, auth):
    approve(auth, fields_of(quota="30명"))
    client.put(f"/scraps/{SID}", params={"student_id": S1})
    from_scraps = client.get("/scraps", params={"student_id": S1}).json()["items"][0]["item"]
    assert times(detail()) == times(list_item()) == times(from_scraps)


def test_values_survive_a_reseed(db, auth):
    approve(auth, fields_of(quota="30명"))
    before = times(detail())
    seed_from_files()
    assert times(detail()) == before


# ---------- 시각 변환·예외 ----------

def store(last, changed):
    repository.save_edit(
        session.get_engine(), SID,
        {"state": "approved", "approved": None, "draft": None, "last_verified_at": last, "changed_at": changed},
        {"at": "2026-11-30T00:00:00+00:00", "by": "t", "action": "approve", "note": None, "changes": []},
    )


def test_utc_times_are_shown_in_korea_time_including_the_date_rollover(db):
    store("2026-11-30T14:44:56+00:00", "2026-11-30T15:00:00+00:00")
    assert times(detail()) == ("2026-11-30T23:44:56+09:00", "2026-12-01T00:00:00+09:00")


def test_a_time_without_a_zone_is_taken_as_utc(db):
    store("2026-11-30T14:44:56", None)
    assert times(detail()) == ("2026-11-30T23:44:56+09:00", None)


def test_a_date_only_stored_value_stays_a_date_and_never_becomes_a_made_up_time(db):
    store("2026-11-23", None)  # 수정본만 저장해도 기록에 검수일이 날짜로 들어간다
    assert times(detail()) == ("2026-11-23", None)


def test_saving_a_draft_keeps_the_review_date_as_a_date(db, auth):
    client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(quota="30명"), headers=auth)
    assert times(detail()) == (REVIEW_DATE, None) and "T" not in detail()["last_verified_at"]


def test_an_unreadable_stored_time_falls_back_to_the_review_date(db):
    store("어제", "내일")
    assert times(detail()) == (REVIEW_DATE, None)


def test_reading_the_records_failing_does_not_break_student_views(db, monkeypatch):
    def boom(engine):
        raise RuntimeError("DB 오류")

    monkeypatch.setattr(repository, "read_edits", boom)
    assert detail()["last_verified_at"] == REVIEW_DATE
    assert list_item()["last_verified_at"] == REVIEW_DATE


def test_a_notice_without_review_date_has_no_time():
    notice = make([cond("degree", "==", "학부")], sid="V-1", source="external")
    assert notice.review.reviewed_at is None
    assert verification_for(notice, None) == (None, None)


def test_stored_time_wins_over_the_review_date():
    notice = make([cond("degree", "==", "학부")], sid="V-2", source="external")
    assert verification_for(notice, {"last_verified_at": "2026-12-01T00:00:00+00:00", "changed_at": None}) == ("2026-12-01T09:00:00+09:00", None)


# ---------- 공유 모델은 그대로 ----------

def test_the_shared_model_is_unchanged_and_only_the_response_gets_the_fields():
    assert "last_verified_at" not in Scholarship.model_fields and "changed_at" not in Scholarship.model_fields


def test_detail_is_otherwise_identical_to_the_notice(db):
    body = detail()
    rest = {k: v for k, v in body.items() if k not in ("last_verified_at", "changed_at", "attachments")}
    assert Scholarship.model_validate(rest) == BASE[SID]


def test_export_still_works(db):
    assert client.get("/export", params={"student_id": S1}).status_code == 200
