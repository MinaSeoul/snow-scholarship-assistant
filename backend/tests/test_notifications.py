"""변경 알림(/notifications)과 알림 작업 테스트

핵심: 관리자가 승인하면 그 공고를 스크랩한 학생에게만 알림이 생기고, 알림을 만들지 못해도 승인은 막히지 않으며
나중에 다시 시도해서 알림이 생긴다. 같은 변경의 알림은 학생에게 한 번만 간다.
DB가 필요한 기능이라 SQLite 파일 DB로 돌린다.

담당: ① 백엔드·판정
"""
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import repository, session
from app.db.seed import seed_from_files
from app.main import app
from app.services import mock_portal, scholarships
from app.services import deadline_alerts
from app.services import notifications as notif
from app.services.admin_edits import ChangeItem, fields_from_scholarship

client = TestClient(app)

SID = "EX-2026-025"  # 재단 마감 2026-12-11T23:59, 조건: 학부 · 2~3학년 · 2학기 이상 · 평점 3.5 이상
OTHER = "IN-2026-004"
STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
S1, S2, S3 = STUDENTS[0], STUDENTS[1], STUDENTS[2]
BASE = {s.id: s for s in scholarships.load_scholarships_from_files().items}
PASSWORD = "test-pass-123"
YEAR_INDEX = next(i for i, c in enumerate(BASE[SID].conditions) if c.field == "current_year" and c.op == ">=")


@pytest.fixture(autouse=True)
def _fixed_now(monkeypatch):
    """마감 알림이 쓰는 '지금'을 고정한다. 이 파일은 변경 알림 시험이라, 공고 마감(2026-12-11)이 가까워져
    마감 알림이 끼어들면 날짜에 따라 결과가 달라진다."""
    fixed = datetime(2026, 12, 1, 10, 0, tzinfo=timezone(timedelta(hours=9)))
    monkeypatch.setattr(deadline_alerts, "now_kst", lambda: fixed)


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


def fields_of(scholarship_id: str = SID, **changes) -> dict:
    data = fields_from_scholarship(BASE[scholarship_id]).model_dump()
    data.update(changes)
    return data


def with_condition(index: int, value: str, **changes) -> dict:
    data = fields_of(**changes)
    data["conditions"][index] = value
    return data


def edit_and_approve(auth, data: dict, scholarship_id: str = SID, note: str = ""):
    assert client.put(f"/admin/scholarships/{scholarship_id}/draft", json=data, headers=auth).status_code == 200
    response = client.post(f"/admin/scholarships/{scholarship_id}/approve", json={"note": note}, headers=auth)
    assert response.status_code == 200
    return response


def scrap(student: str, scholarship_id: str = SID, alert: bool | None = None):
    body = {"alert_enabled": alert} if alert is not None else None
    assert client.put(f"/scraps/{scholarship_id}", params={"student_id": student}, json=body).status_code == 200


def inbox(student: str, **params) -> dict:
    response = client.get("/notifications", params={"student_id": student, **params})
    assert response.status_code == 200
    return response.json()


def jobs() -> dict:
    return repository.count_jobs(session.get_engine())


def judge_status(student: str, scholarship_id: str = SID) -> str:
    return client.get("/judge", params={"student_id": student, "scholarship_id": scholarship_id}).json()["status"]


# ---------- 누가 받나 ----------

def test_only_students_who_scrapped_the_notice_get_a_notification(auth):
    scrap(S1)
    scrap(S2, OTHER)  # 다른 공고를 스크랩한 학생
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert inbox(S1)["unread_count"] == 1
    assert inbox(S2)["items"] == [] and inbox(S3)["items"] == []


def test_a_notice_nobody_scrapped_creates_no_notification_and_finishes_the_job(auth):
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert all(inbox(s)["items"] == [] for s in (S1, S2, S3))
    assert jobs() == {"pending": 0, "failed": 0}


def test_change_notification_ignores_the_alert_setting(auth):
    scrap(S1, alert=False)
    scrap(S2, alert=True)
    edit_and_approve(auth, fields_of(quota="30명"))
    assert len(inbox(S1)["items"]) == 1 and len(inbox(S2)["items"]) == 1


def test_scrapping_after_the_change_gets_nothing(auth):
    edit_and_approve(auth, fields_of(quota="30명"))
    scrap(S1)
    assert inbox(S1)["items"] == []


# ---------- 알림 내용 ----------

def test_extended_deadline_notification(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    item = inbox(S1)["items"][0]
    assert item["kind"] == "deadline_extended" and item["scholarship_id"] == SID
    assert item["title"] == f"마감이 연장됐어요 · {BASE[SID].name}"
    assert "재단 마감: 2026-12-11 23:59 → 2026-12-20 23:59" in item["body"]
    assert item["read_at"] is None and item["created_at"]
    assert item["data"]["kinds"] == ["deadline_extended"]
    assert item["data"]["changes"][0] == {
        "key": "deadline_foundation", "label": "재단 마감", "before": "2026-12-11T23:59", "after": "2026-12-20T23:59",
    }


def test_shortened_deadline_takes_priority_over_other_changes(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-05T23:59", quota="30명"))
    item = inbox(S1)["items"][0]
    assert item["kind"] == "deadline_shortened"
    assert item["title"].startswith("마감이 앞당겨졌어요")
    assert item["data"]["kinds"] == ["deadline_shortened", "info_changed"]


def test_one_notification_per_approval_even_with_several_changes(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59", quota="30명", amount="500만원"))
    items = inbox(S1)["items"]
    assert len(items) == 1 and len(items[0]["data"]["changes"]) == 3
    assert "개 항목" not in items[0]["body"]  # 3개까지는 모두 보여 준다


def test_body_lists_at_most_three_changes_and_counts_the_rest(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(
        deadline_foundation="2026-12-20T23:59", quota="30명", amount="500만원", announce_at="2026-12-30",
    ))
    item = inbox(S1)["items"][0]
    assert "외 1개 항목" in item["body"] and len(item["data"]["changes"]) == 4


def test_condition_change_uses_the_korean_condition_name(auth):
    scrap(S1)
    edit_and_approve(auth, with_condition(YEAR_INDEX, "3"))
    item = inbox(S1)["items"][0]
    assert item["kind"] == "condition_changed"
    assert "현재 학년: 2 → 3" in item["body"]


def test_unchanged_approval_creates_no_notification(auth):
    scrap(S1)
    assert client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth).status_code == 200
    assert inbox(S1)["items"] == [] and jobs() == {"pending": 0, "failed": 0}


# ---------- 판정이 바뀐 학생 ----------

def test_students_whose_judgment_changed_see_before_and_after(auth):
    for student in STUDENTS:
        scrap(student)
    before = {s: judge_status(s) for s in STUDENTS}
    edit_and_approve(auth, with_condition(YEAR_INDEX, "4"))  # 2학년 이상 → 4학년 이상
    after = {s: judge_status(s) for s in STUDENTS}
    changed = [s for s in STUDENTS if before[s] != after[s]]
    assert changed and len(changed) < len(STUDENTS)  # 일부만 바뀌는 시나리오여야 의미가 있다
    for student in STUDENTS:
        item = inbox(student)["items"][0]  # 스크랩한 모든 학생이 알림을 받는다
        assert item["data"]["status_changed"] is (before[student] != after[student])
        assert item["data"]["status_before"] == before[student] and item["data"]["status_after"] == after[student]
        assert ("내 판정:" in item["body"]) is (student in changed)
    sample = inbox(changed[0])["items"][0]
    assert f"{sample['data']['label_before']} → {sample['data']['label_after']}" in sample["body"]
    assert "다시 계산" in sample["body"] and "원문" in sample["body"]


def test_notification_never_claims_eligibility(auth):
    for student in STUDENTS:
        scrap(student)
    edit_and_approve(auth, with_condition(YEAR_INDEX, "1"))
    for student in STUDENTS:
        body = inbox(student)["items"][0]["body"]
        assert "지원할 수 있" not in body and "신청하세요" not in body


# ---------- 숨김과 다시 보임 ----------

def test_flagging_does_not_notify(auth):
    scrap(S1)
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    assert inbox(S1)["items"] == [] and jobs() == {"pending": 0, "failed": 0}


def test_a_notice_becoming_visible_again_does_not_notify(auth):
    scrap(S1)
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert inbox(S1)["items"] == []  # 학생에게 보이지 않던 동안의 수정이라 알릴 변경이 아니다


# ---------- 승인과 알림 작업 ----------

def test_approval_and_its_job_are_saved_together(auth, monkeypatch):
    scrap(S1)

    class Broken:
        def __init__(self, **kwargs):
            raise RuntimeError("작업 저장 실패")

    monkeypatch.setattr(repository, "NotificationJobRow", Broken)
    client.put(f"/admin/scholarships/{SID}/draft", json=fields_of(quota="30명"), headers=auth)
    local = TestClient(app, raise_server_exceptions=False)
    assert local.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth).status_code == 500
    record = client.get(f"/admin/scholarships/{SID}", headers=auth).json()["record"]
    assert record["state"] == "changed" and record["draft"] is not None  # 승인이 되돌아갔다
    assert [h["action"] for h in record["history"]] == ["edit"]
    assert client.get(f"/scholarships/{SID}").json()["quota"] == BASE[SID].quota  # 학생에게는 이전 값


def test_failure_to_create_notifications_does_not_block_the_approval(auth, monkeypatch):
    scrap(S1)

    def boom(engine, job):
        raise RuntimeError("알림 생성 실패")

    monkeypatch.setattr(notif, "_process_job", boom)
    response = edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert response.json()["record"]["state"] == "approved"
    assert client.get(f"/dday?scholarship_id={SID}").json()["foundation"]["deadline"].startswith("2026-12-20T23:59")
    assert jobs() == {"pending": 1, "failed": 0}
    assert repository.read_notifications(session.get_engine(), S1, False, 10) == []  # 알림은 아직 없다


def test_pending_job_is_retried_when_the_student_opens_the_inbox(auth, monkeypatch):
    scrap(S1)
    original = notif._process_job
    monkeypatch.setattr(notif, "_process_job", lambda engine, job: (_ for _ in ()).throw(RuntimeError("일시 오류")))
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert jobs()["pending"] == 1
    monkeypatch.setattr(notif, "_process_job", original)  # 오류가 사라짐
    body = inbox(S1)  # 알림함을 열면 대기 중인 작업을 다시 시도한다
    assert len(body["items"]) == 1 and body["items"][0]["kind"] == "deadline_extended"
    assert jobs() == {"pending": 0, "failed": 0}


def test_pending_job_is_retried_on_server_start(auth, monkeypatch):
    from app.db.seed import init_db_if_configured

    scrap(S1)
    original = notif._process_job
    monkeypatch.setattr(notif, "_process_job", lambda engine, job: (_ for _ in ()).throw(RuntimeError("일시 오류")))
    edit_and_approve(auth, fields_of(quota="30명"))
    monkeypatch.setattr(notif, "_process_job", original)
    init_db_if_configured()  # 서버를 다시 시작할 때
    assert len(inbox(S1)["items"]) == 1 and jobs()["pending"] == 0


def test_pending_job_is_retried_when_the_admin_opens_the_list(auth, monkeypatch):
    scrap(S1)
    original = notif._process_job
    monkeypatch.setattr(notif, "_process_job", lambda engine, job: (_ for _ in ()).throw(RuntimeError("일시 오류")))
    edit_and_approve(auth, fields_of(quota="30명"))
    monkeypatch.setattr(notif, "_process_job", original)
    listing = client.get("/admin/scholarships", headers=auth).json()
    assert listing["notification_jobs"] == {"pending": 0, "failed": 0}
    assert len(inbox(S1)["items"]) == 1


def test_job_fails_after_five_attempts_and_admin_can_retry(auth, monkeypatch):
    scrap(S1)
    original = notif._process_job
    monkeypatch.setattr(notif, "_process_job", lambda engine, job: (_ for _ in ()).throw(RuntimeError("계속 실패")))
    edit_and_approve(auth, fields_of(quota="30명"))  # 1번째 시도
    for _ in range(notif.MAX_ATTEMPTS - 1):
        notif.process_pending()
    assert jobs() == {"pending": 0, "failed": 1}
    assert client.get("/admin/scholarships", headers=auth).json()["notification_jobs"]["failed"] == 1
    assert notif.process_pending() == {"done": 0, "failed": 0, "notifications": 0}  # failed는 자동으로 다시 하지 않는다

    monkeypatch.setattr(notif, "_process_job", original)
    retry = client.post("/admin/notifications/retry", headers=auth).json()
    assert retry["reset"] == 1 and retry["done"] == 1 and retry["notifications"] == 1
    assert retry["notification_jobs"] == {"pending": 0, "failed": 0}
    assert len(inbox(S1)["items"]) == 1


def test_retry_endpoint_needs_admin_token(db):
    assert client.post("/admin/notifications/retry").status_code == 401


def test_processing_the_same_job_twice_does_not_duplicate(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(quota="30명"))
    engine = session.get_engine()
    with engine.begin() as conn:  # 작업을 다시 대기로 돌려 같은 변경을 한 번 더 처리하게 한다
        conn.execute(text("UPDATE notification_jobs SET status = 'pending'"))
    result = notif.process_pending()
    assert result["done"] == 1 and result["notifications"] == 0
    assert len(inbox(S1)["items"]) == 1


def test_two_approvals_make_two_notifications(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(quota="30명"))
    edit_and_approve(auth, fields_of(quota="40명"))
    items = inbox(S1)["items"]
    assert len(items) == 2 and items[0]["id"] > items[1]["id"]  # 최근 것이 먼저


# ---------- 알림함 조회와 읽음 ----------

def test_unread_only_and_limit(auth):
    scrap(S1)
    for quota in ("30명", "40명", "50명"):
        edit_and_approve(auth, fields_of(quota=quota))
    assert len(inbox(S1, limit=2)["items"]) == 2
    first = inbox(S1)["items"][0]["id"]
    client.post("/notifications/read", json={"student_id": S1, "ids": [first]})
    body = inbox(S1, unread_only=True)
    assert body["unread_count"] == 2 and first not in [i["id"] for i in body["items"]]
    assert client.get("/notifications", params={"student_id": S1, "limit": 0}).status_code == 422
    assert client.get("/notifications", params={"student_id": S1, "limit": 101}).status_code == 422


def test_mark_read_by_ids_all_and_idempotent(auth):
    scrap(S1)
    for quota in ("30명", "40명", "50명"):
        edit_and_approve(auth, fields_of(quota=quota))
    ids = [i["id"] for i in inbox(S1)["items"]]
    one = client.post("/notifications/read", json={"student_id": S1, "ids": [ids[0]]})
    assert one.status_code == 200 and one.json() == {"unread_count": 2}
    assert client.post("/notifications/read", json={"student_id": S1, "ids": [ids[0]]}).json() == {"unread_count": 2}
    first_read_at = next(i for i in inbox(S1)["items"] if i["id"] == ids[0])["read_at"]
    assert first_read_at
    everything = client.post("/notifications/read", json={"student_id": S1, "all": True})
    assert everything.json() == {"unread_count": 0}
    assert next(i for i in inbox(S1)["items"] if i["id"] == ids[0])["read_at"] == first_read_at  # 읽은 시각은 유지


def test_other_students_notification_ids_are_ignored(auth):
    scrap(S1)
    scrap(S2)
    edit_and_approve(auth, fields_of(quota="30명"))
    mine = inbox(S1)["items"][0]["id"]
    response = client.post("/notifications/read", json={"student_id": S2, "ids": [mine]})
    assert response.status_code == 200
    assert inbox(S1)["unread_count"] == 1  # S2가 S1의 알림을 읽음 처리하지 못한다


def test_read_needs_ids_or_all(db):
    assert client.post("/notifications/read", json={"student_id": S1}).status_code == 422
    assert client.post("/notifications/read", json={"student_id": S1, "ids": []}).status_code == 422


def test_unknown_student_is_404(db):
    assert client.get("/notifications", params={"student_id": "NOPE"}).status_code == 404
    assert client.post("/notifications/read", json={"student_id": "NOPE", "all": True}).status_code == 404
    assert client.get("/notifications").status_code == 422


def test_without_db_returns_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    assert client.get("/notifications", params={"student_id": S1}).status_code == 503
    assert client.post("/notifications/read", json={"student_id": S1, "all": True}).status_code == 503


# ---------- 보관 100건, 시드 이후 ----------

def row(student: str, n: int) -> dict:
    return {
        "student_id": student, "scholarship_id": SID, "change_id": n, "kind": "info_changed", "title": f"t{n}",
        "body": "b", "data": {}, "created_at": "2026-11-30T12:00:00+09:00", "read_at": None,
    }


def test_only_the_latest_100_notifications_are_kept_per_student(db):
    engine = session.get_engine()
    for n in range(1, 106):
        assert repository.insert_notification(engine, row(S1, n))
    repository.insert_notification(engine, row(S2, 1))
    repository.trim_notifications(engine, S1, notif.KEEP_PER_STUDENT)
    kept = repository.read_notifications(engine, S1, False, 100)
    assert len(kept) == 100
    assert [k["title"] for k in kept][0] == "t105" and [k["title"] for k in kept][-1] == "t6"  # 오래된 5건만 지워짐
    assert len(repository.read_notifications(engine, S2, False, 100)) == 1  # 다른 학생은 그대로


def test_a_new_notification_pushes_out_the_oldest_when_the_inbox_is_full(auth):
    engine = session.get_engine()
    for n in range(1, notif.KEEP_PER_STUDENT + 1):  # 이미 100건이 찬 알림함
        repository.insert_notification(engine, row(S1, 1000 + n))
    scrap(S1)
    edit_and_approve(auth, fields_of(quota="30명"))  # 승인 흐름에서 새 알림이 생긴다
    items = repository.read_notifications(engine, S1, False, 200)
    assert len(items) == notif.KEEP_PER_STUDENT
    assert items[0]["kind"] == "info_changed" and items[0]["title"] != "t1100"  # 가장 최근 것이 새 알림
    assert "t1001" not in [i["title"] for i in items]  # 가장 오래된 것이 밀려났다
    assert "t1002" in [i["title"] for i in items]  # 두 번째로 오래된 것은 남아 있다


def test_duplicate_student_and_change_is_rejected(db):
    engine = session.get_engine()
    assert repository.insert_notification(engine, row(S1, 7)) is True
    assert repository.insert_notification(engine, row(S1, 7)) is False
    assert repository.insert_notification(engine, row(S2, 7)) is True


def test_notifications_survive_reseed(auth):
    scrap(S1)
    edit_and_approve(auth, fields_of(quota="30명"))
    seed_from_files()  # 서버를 다시 시작할 때와 같다
    assert len(inbox(S1)["items"]) == 1


# ---------- 순수 로직 ----------

def change(key, before, after, label="x"):
    return ChangeItem(key=key, label=label, before=before, after=after)


def test_classify():
    assert notif.classify([change("deadline_foundation", "2026-12-11T23:59", "2026-12-20T23:59")]) == ["deadline_extended"]
    assert notif.classify([change("deadline_school", "2026-12-11T17:00", "2026-12-01T17:00")]) == ["deadline_shortened"]
    assert notif.classify([change("deadline_school", "", "2026-12-01T17:00")]) == ["deadline_extended"]  # 없던 마감이 생김
    assert notif.classify([change("deadline_school", "2026-12-01T17:00", "")]) == ["info_changed"]  # 마감이 없어짐
    assert notif.classify([change("conditions.2", "2", "3")]) == ["condition_changed"]
    assert notif.classify([change("quota", "", "30명")]) == ["info_changed"]
    assert notif.classify([]) == []


def test_classify_orders_by_priority_without_duplicates():
    kinds = notif.classify([
        change("quota", "", "1"), change("conditions.0", "a", "b"), change("conditions.1", "c", "d"),
        change("deadline_school", "2026-12-11T17:00", "2026-12-12T17:00"),
        change("deadline_foundation", "2026-12-11T17:00", "2026-12-01T17:00"),
    ])
    assert kinds == ["deadline_shortened", "condition_changed", "deadline_extended", "info_changed"]


def test_build_text_without_status_change():
    title, body = notif.build_text("공고", ["deadline_extended"], [("교내 마감", "2026-12-01T17:00", "2026-12-08T17:00")], "확인 필요", "확인 필요", False)
    assert title == "마감이 연장됐어요 · 공고"
    assert body.splitlines()[0] == "교내 마감: 2026-12-01 17:00 → 2026-12-08 17:00"
    assert "내 판정" not in body and body.endswith("공고 원문을 확인해 주세요.")


def test_build_text_shows_missing_values_as_none():
    _, body = notif.build_text("공고", ["info_changed"], [("선발 규모", "", "30명")], "확인 필요", "확인 필요", False)
    assert "선발 규모: 없음 → 30명" in body


def test_one_students_error_does_not_block_the_other_students(auth, monkeypatch):
    scrap(S1)
    scrap(S2)
    real_judge = notif.judge

    def judge_failing_for_s1(student, scholarship, *, student_id, checks=None):
        if student_id == S1:
            raise RuntimeError("boom")
        return real_judge(student, scholarship, student_id=student_id, checks=checks)

    monkeypatch.setattr(notif, "judge", judge_failing_for_s1)
    edit_and_approve(auth, fields_of(deadline_foundation="2026-12-20T23:59"))
    assert inbox(S2)["unread_count"] == 1  # S1 때문에 S2의 알림이 막히지 않는다
    assert inbox(S1)["items"] == []
    monkeypatch.setattr(notif, "judge", real_judge)
    notif.process_pending()  # 실패한 작업이 다시 시도되어 S1도 받는다 (S2는 중복되지 않는다)
    assert inbox(S1)["unread_count"] == 1 and inbox(S2)["unread_count"] == 1
