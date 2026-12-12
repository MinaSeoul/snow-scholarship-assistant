"""마감 알림(D-7·D-1)과 메일 발송 테스트

알림함 알림은 학생이 알림함을 열 때 만들고, 메일은 하루 1회 호출로 보낸다. 같은 (학생, 공고, 마감, 단계)에는 한 번만 알리고,
메일 서비스가 실패해도 알림함은 영향을 받지 않으며, 받는 주소·API 키는 로그에 남지 않는다.
메일 서비스 호출은 가짜 전송(httpx.MockTransport)으로 막아서 실제 메일은 나가지 않는다.

담당: ① 백엔드·판정
"""
import json
import logging
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app.db import repository, session
from app.db.seed import seed_from_files
from app.main import app
from app.services import deadline_alerts, mail, mail_templates, mock_portal, scholarships
from app.services.admin_edits import fields_from_scholarship
from app.services.deadline_alerts import due_stage
from tests.profile_factory import profile
from tests.scholarship_factory import cond, make

client = TestClient(app)
KST = timezone(timedelta(hours=9))

SID = "EX-2026-025"  # 재단 마감 2026-12-11T23:59 (교내 마감 없음)
STUDENTS = [s.student_id for s in mock_portal.list_students_from_files()]
S1, S2 = STUDENTS[0], STUDENTS[1]
BASE = {s.id: s for s in scholarships.load_scholarships_from_files().items}
PASSWORD = "test-pass-123"
CRON = "cron-secret-123"
SECRET_KEY = "SUPER-SECRET-API-KEY"
EMAIL = "student.one@example.com"


def at(day: int, hour: int = 10, month: int = 12) -> datetime:
    return datetime(2026, month, day, hour, 0, tzinfo=KST)


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("CRON_TOKEN", CRON)
    for name in ("MAIL_PROVIDER", "MAIL_API_KEY", "MAIL_FROM", "MAIL_FROM_NAME", "PUBLIC_APP_URL"):
        monkeypatch.delenv(name, raising=False)
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def now(monkeypatch):
    """알림이 쓰는 '지금'을 정한다. now.set(datetime)"""
    state = {"value": at(4)}
    monkeypatch.setattr(deadline_alerts, "now_kst", lambda: state["value"])

    class Clock:
        def set(self, value: datetime) -> None:
            state["value"] = value

    return Clock()


def _without_email(student):
    return student.model_copy(update={"email": None}) if student else student


@pytest.fixture(autouse=True)
def no_email(monkeypatch):
    """기본은 이메일이 없는 학생으로 둔다 (가상 학생 데이터의 포털 이메일은 쓰지 않는다)."""
    real = mock_portal.get_student
    monkeypatch.setattr(deadline_alerts, "get_student", lambda student_id: _without_email(real(student_id)))


@pytest.fixture
def with_email(monkeypatch):
    """학생 S1에게만 테스트용 이메일이 있는 것으로 한다."""
    real = mock_portal.get_student

    def fake(student_id):
        student = real(student_id)
        return student.model_copy(update={"email": EMAIL}) if student and student_id == S1 else _without_email(student)

    monkeypatch.setattr(deadline_alerts, "get_student", fake)


@pytest.fixture
def auth(db):
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": PASSWORD}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def configure(monkeypatch, provider="resend"):
    monkeypatch.setenv("MAIL_PROVIDER", provider)
    monkeypatch.setenv("MAIL_API_KEY", SECRET_KEY)
    monkeypatch.setenv("MAIL_FROM", "noreply@example.com")


def fake_mail_api(monkeypatch, handler=None):
    """메일 서비스 호출을 가로채 요청을 모은다. 기본은 성공."""
    calls: list[httpx.Request] = []

    def default(request):
        return httpx.Response(200, json={"id": "msg-1", "messageId": "<msg-1@brevo>"})

    def record(request):
        calls.append(request)
        return (handler or default)(request)

    monkeypatch.setattr(mail, "_client", lambda: httpx.Client(transport=httpx.MockTransport(record)))
    return calls


def scrap(student, scholarship_id=SID, alert=True):
    body = {"alert_enabled": alert} if alert is not None else None
    assert client.put(f"/scraps/{scholarship_id}", params={"student_id": student}, json=body).status_code == 200


def inbox(student, **params):
    response = client.get("/notifications", params={"student_id": student, **params})
    assert response.status_code == 200
    return response.json()


def kinds(student):
    return [i["kind"] for i in inbox(student)["items"]]


def alerts(student=None):
    return repository.read_alerts(session.get_engine(), student)


# ---------- 단계 계산 (순수) ----------

N = make([cond("degree", "==", "학부")], sid="A-1", source="external", school="2026-12-10T17:00:00+09:00", foundation="2026-12-20T23:59:00+09:00")


@pytest.mark.parametrize("day,stage,days_left", [
    (2, None, 8), (3, "d7", 7), (4, "d7", 6), (8, "d7", 2), (9, "d1", 1), (10, "d1", 0),
])
def test_stage_by_days_left(day, stage, days_left):
    notice = make([cond("degree", "==", "학부")], sid="A-2", source="external", foundation="2026-12-10T17:00:00+09:00")
    result = due_stage(notice, at(day))
    assert (result["stage"] if result else None) == stage
    if result:
        assert result["days_left"] == days_left


def test_a_closed_deadline_is_never_alerted():
    notice = make([cond("degree", "==", "학부")], sid="A-3", source="external", foundation="2026-12-10T17:00:00+09:00")
    assert due_stage(notice, at(10, hour=18)) is None  # 마감 시각이 지났다
    assert due_stage(notice, at(15)) is None


def test_rolling_notices_are_skipped():
    notice = make([cond("degree", "==", "학부")], sid="A-4", source="external", foundation="2026-12-10T17:00:00+09:00").model_copy(update={"rolling": True})
    assert due_stage(notice, at(9)) is None


def test_notice_without_deadlines_is_skipped():
    assert due_stage(make([cond("degree", "==", "학부")], sid="A-5", source="external"), at(9)) is None


def test_the_earliest_open_deadline_is_used_and_school_wins_ties():
    # 교내 12/10, 재단 12/20: 12/5에는 교내(남은 5일)
    result = due_stage(N, at(5))
    assert result["kind"] == "school" and result["stage"] == "d7"
    # 교내 마감이 지나면 재단 마감을 본다 (12/11에는 재단까지 9일 → 아직 알림 없음, 12/14에는 6일 → d7)
    assert due_stage(N, at(11)) is None
    late = due_stage(N, at(14))
    assert late["kind"] == "foundation" and late["stage"] == "d7" and late["days_left"] == 6
    tie = make([cond("degree", "==", "학부")], sid="A-6", source="external", school="2026-12-10T17:00:00+09:00", foundation="2026-12-10T23:59:00+09:00")
    assert due_stage(tie, at(8))["kind"] == "school"


# ---------- 알림함 알림 ----------

def test_enabled_scrap_gets_a_d7_notification(db, now):
    scrap(S1)
    now.set(at(4))  # 마감까지 7일
    items = inbox(S1)["items"]
    assert [i["kind"] for i in items] == ["deadline_d7"]
    item = items[0]
    assert item["scholarship_id"] == SID and BASE[SID].name in item["title"] and "D-7" in item["title"]
    assert item["body"] == "재단 마감 2026-12-11 23:59이에요."
    assert item["data"] == {"stage": "d7", "deadline": "2026-12-11T23:59:00+09:00", "deadline_kind": "foundation", "days_left": 7}
    assert item["read_at"] is None


def test_disabled_scrap_gets_nothing(db, now):
    scrap(S1, alert=False)
    now.set(at(10))
    assert inbox(S1)["items"] == []


def test_scrap_saved_without_a_body_keeps_alerts_off(db, now):
    scrap(S1, alert=None)
    now.set(at(10))
    assert inbox(S1)["items"] == []


def test_opening_the_inbox_twice_does_not_duplicate(db, now):
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    assert len(inbox(S1)["items"]) == 1 and len(alerts(S1)) == 1


def test_stages_arrive_one_by_one_and_only_once(db, now):
    scrap(S1)
    # 마감은 12/11 23:59: 12/3은 8일 전이라 아직, 12/4부터 d7, 12/10부터 d1, 당일에는 같은 단계라 새 알림이 없다
    for day, expected in [(3, []), (4, ["deadline_d7"]), (6, ["deadline_d7"]), (10, ["deadline_d1", "deadline_d7"]), (11, ["deadline_d1", "deadline_d7"])]:
        now.set(at(day))
        assert sorted(kinds(S1)) == expected, day


def test_d1_title_says_tomorrow_the_day_before(db, now):
    scrap(S1)
    now.set(at(10))  # 내일 마감
    assert inbox(S1)["items"][0]["title"].startswith("내일 마감")
    now.set(at(11))  # 당일: 같은 단계(d1)라 새 알림이 없고, 전날 알림이 그대로 있다
    assert len(inbox(S1)["items"]) == 1 and inbox(S1)["items"][0]["title"].startswith("내일 마감")


def test_d1_title_says_today_when_first_alerted_on_the_last_day(db, now):
    scrap(S1)
    now.set(at(11))
    assert inbox(S1)["items"][0]["title"].startswith("오늘 마감")


def test_turning_alerts_on_late_gets_only_the_current_stage(db, now):
    scrap(S1, alert=False)
    now.set(at(8))  # 남은 3일
    assert inbox(S1)["items"] == []
    scrap(S1, alert=True)
    assert kinds(S1) == ["deadline_d7"]
    now.set(at(10))
    assert sorted(kinds(S1)) == ["deadline_d1", "deadline_d7"]


def test_missed_days_give_only_the_current_stage(db, now):
    scrap(S1)
    now.set(at(11))  # 7일 구간을 건너뛰고 처음 열었다
    assert kinds(S1) == ["deadline_d1"]


def test_too_early_and_too_late_get_nothing(db, now):
    scrap(S1)
    now.set(at(1))
    assert inbox(S1)["items"] == []
    now.set(at(12))  # 마감 지남
    assert inbox(S1)["items"] == []


def test_unscrapping_stops_alerts(db, now):
    scrap(S1)
    client.delete(f"/scraps/{SID}", params={"student_id": S1})
    now.set(at(10))
    assert inbox(S1)["items"] == []


def test_other_students_are_not_affected(db, now):
    scrap(S1)
    scrap(S2, alert=False)
    now.set(at(10))
    assert kinds(S1) and inbox(S2)["items"] == []


def test_a_notice_hidden_by_the_admin_is_not_alerted(db, now, auth):
    scrap(S1)
    client.post(f"/admin/scholarships/{SID}/flag", json={"note": "확인 중"}, headers=auth)
    now.set(at(10))
    assert inbox(S1)["items"] == []


def test_a_changed_deadline_makes_new_alerts(db, now, auth):
    scrap(S1)
    now.set(at(10))
    assert kinds(S1) == ["deadline_d1"]
    data = fields_from_scholarship(BASE[SID]).model_dump()
    data["deadline_foundation"] = "2026-12-16T23:59"  # 연장
    client.put(f"/admin/scholarships/{SID}/draft", json=data, headers=auth)
    client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth)
    now.set(at(10))  # 새 마감까지 6일
    assert sorted(kinds(S1)) == ["deadline_d1", "deadline_d7", "deadline_extended"]  # 변경 알림도 함께


def test_deadline_alerts_and_change_alerts_coexist(db, now, auth):
    scrap(S1)
    data = fields_from_scholarship(BASE[SID]).model_dump()
    data["quota"] = "30명"
    client.put(f"/admin/scholarships/{SID}/draft", json=data, headers=auth)
    client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth)
    now.set(at(4))
    assert sorted(kinds(S1)) == ["deadline_d7", "info_changed"]
    now.set(at(10))
    assert sorted(kinds(S1)) == ["deadline_d1", "deadline_d7", "info_changed"]


def test_alert_notifications_can_be_marked_read(db, now):
    scrap(S1)
    now.set(at(4))
    item = inbox(S1)["items"][0]
    assert client.post("/notifications/read", json={"student_id": S1, "ids": [item["id"]]}).json() == {"unread_count": 0}
    assert len(inbox(S1)["items"]) == 1  # 읽어도 다시 만들지 않는다


def test_notification_survives_reseed_and_is_not_recreated(db, now):
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    seed_from_files()
    assert len(inbox(S1)["items"]) == 1 and len(alerts(S1)) == 1


def test_alert_generation_failure_does_not_break_the_inbox(db, now, monkeypatch):
    scrap(S1)
    now.set(at(4))
    monkeypatch.setattr(repository, "create_deadline_alert", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("fail")))
    assert client.get("/notifications", params={"student_id": S1}).status_code == 200


def test_alert_and_notification_are_created_together(db, now, monkeypatch):
    scrap(S1)
    now.set(at(4))
    engine = session.get_engine()
    monkeypatch.setattr(repository, "NotificationRow", lambda **k: (_ for _ in ()).throw(RuntimeError("fail")))
    deadline_alerts.generate_for_student(S1, now=at(4))
    monkeypatch.undo()
    assert repository.read_alerts(engine, S1) == []  # 알림함 알림이 실패하면 기록도 남지 않아서 다시 시도할 수 있다


# ---------- 메일 상태: 이메일이 있는가 ----------

def test_student_without_email_is_marked_skipped(db, now):
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    [row] = alerts(S1)
    assert row["mail_status"] == "skipped" and row["mail_error"] == "no_email"


def test_student_with_email_is_marked_pending(db, now, with_email):
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    assert alerts(S1)[0]["mail_status"] == "pending"


# ---------- 메일 발송 ----------

def test_without_mail_settings_nothing_is_sent_and_mail_stays_pending(db, now, with_email, monkeypatch):
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    result = deadline_alerts.send_pending_mails(at(4))
    assert result == {"sent": 0, "failed": 0, "skipped": 0, "not_configured": 1}
    assert calls == [] and alerts(S1)[0]["mail_status"] == "pending"


def test_resend_request_shape(db, now, with_email, monkeypatch):
    configure(monkeypatch, "resend")
    monkeypatch.setenv("MAIL_FROM_NAME", "SSA 알림")
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    assert deadline_alerts.send_pending_mails(at(4))["sent"] == 1
    [request] = calls
    body = json.loads(request.content)
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["authorization"] == f"Bearer {SECRET_KEY}"
    assert body["from"] == "SSA 알림 <noreply@example.com>" and body["to"] == [EMAIL]
    assert BASE[SID].name in body["subject"] and "D-7" in body["subject"] and body["text"] and body["html"]
    [row] = alerts(S1)
    assert row["mail_status"] == "sent" and row["mail_attempts"] == 1 and row["mail_sent_at"]


def test_brevo_request_shape(db, now, with_email, monkeypatch):
    configure(monkeypatch, "brevo")
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    assert deadline_alerts.send_pending_mails(at(4))["sent"] == 1
    [request] = calls
    body = json.loads(request.content)
    assert str(request.url) == "https://api.brevo.com/v3/smtp/email"
    assert request.headers["api-key"] == SECRET_KEY and "authorization" not in request.headers
    assert body["sender"] == {"name": "SSA 장학 알림", "email": "noreply@example.com"}
    assert body["to"] == [{"email": EMAIL}] and body["subject"] and body["textContent"] and body["htmlContent"]


def test_a_sent_mail_is_not_sent_again(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    deadline_alerts.send_pending_mails(at(4))
    deadline_alerts.send_pending_mails(at(4))
    deadline_alerts.run_daily(at(4))
    assert len(calls) == 1


def test_failed_mail_is_retried_up_to_three_times(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch, lambda r: httpx.Response(500, json={"message": "server error"}))
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    for expected_attempts in (1, 2, 3):
        result = deadline_alerts.send_pending_mails(at(4))
        assert result["failed"] == 1
        assert alerts(S1)[0]["mail_attempts"] == expected_attempts
    assert deadline_alerts.send_pending_mails(at(4)) == {"sent": 0, "failed": 0, "skipped": 0, "not_configured": 0}  # 더는 시도하지 않는다
    assert len(calls) == 3 and alerts(S1)[0]["mail_status"] == "failed"
    assert len(inbox(S1)["items"]) == 1  # 알림함 알림은 메일 실패와 상관없다


def test_a_failed_mail_that_later_works_is_sent(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    state = {"ok": False}
    fake_mail_api(monkeypatch, lambda r: httpx.Response(200, json={"id": "x"}) if state["ok"] else httpx.Response(503, text="down"))
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    deadline_alerts.send_pending_mails(at(4))
    assert alerts(S1)[0]["mail_status"] == "failed"
    state["ok"] = True
    assert deadline_alerts.send_pending_mails(at(4))["sent"] == 1
    assert alerts(S1)[0]["mail_status"] == "sent"


def test_network_errors_are_recorded_without_raising(db, now, with_email, monkeypatch):
    configure(monkeypatch)

    def boom(request):
        raise httpx.ConnectTimeout("timed out", request=request)

    fake_mail_api(monkeypatch, boom)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    assert deadline_alerts.send_pending_mails(at(4))["failed"] == 1
    assert alerts(S1)[0]["mail_error"] == "ConnectTimeout"


def test_email_addresses_are_removed_from_error_messages(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    fake_mail_api(monkeypatch, lambda r: httpx.Response(403, json={"message": "You can only send to owner@example.com"}))
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    deadline_alerts.send_pending_mails(at(4))
    error = alerts(S1)[0]["mail_error"]
    assert "owner@example.com" not in error and "<email>" in error and error.startswith("HTTP 403")


def test_an_expired_alert_is_not_mailed(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(10))
    inbox(S1)
    assert deadline_alerts.send_pending_mails(at(13))["skipped"] == 1  # 마감이 지난 뒤에야 보내려는 경우
    assert calls == [] and alerts(S1)[0]["mail_error"] == "expired"


def test_a_student_who_lost_the_email_is_skipped(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    monkeypatch.setattr(deadline_alerts, "get_student", lambda student_id: _without_email(mock_portal.get_student(student_id)))  # 이메일이 지워진 학생
    assert deadline_alerts.send_pending_mails(at(4))["skipped"] == 1 and calls == []


def test_receiver_address_and_api_key_never_reach_the_logs(db, now, with_email, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    configure(monkeypatch)
    fake_mail_api(monkeypatch, lambda r: httpx.Response(500, json={"message": f"bad {EMAIL}"}))
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    deadline_alerts.send_pending_mails(at(4))
    for secret in (EMAIL, SECRET_KEY, "student.one"):
        assert secret not in caplog.text


# ---------- 메일 문구 ----------

def render(**over):
    args = dict(student_name="김숙명", scholarship_id=SID, name="테스트 장학금", stage="d7", kind="foundation",
                deadline="2026-12-11T23:59:00+09:00", days_left=7, source_url="https://snowe.example/notice/1")
    args.update(over)
    return mail_templates.render_deadline_mail(**args)


def test_mail_text_has_the_essentials():
    subject, text, html = render()
    assert subject == "[SSA] D-7 · 테스트 장학금"
    for needle in ("김숙명님", "테스트 장학금", "재단 마감: 2026-12-11 23:59", "https://snowe.example/notice/1",
                   f"/scholarships/{SID}", "/chat", "공고 원문에서 지원 조건과 제출 서류를 다시 확인"):
        assert needle in text, needle
    assert "href" in html and "공고 원문 보기" in html


def test_mail_never_claims_eligibility():
    _, text, _ = render()
    assert "지원할 수 있" not in text and "지원 가능 여부를 알려 주는 것은 아니에요" in text


def test_mail_subject_for_the_last_day_and_the_day_before():
    assert render(stage="d1", days_left=1)[0] == "[SSA] 내일 마감 · 테스트 장학금"
    assert render(stage="d1", days_left=0)[0] == "[SSA] 오늘 마감 · 테스트 장학금"


def test_mail_without_source_url_omits_the_link():
    _, text, html = render(source_url=None)
    assert "공고 원문:" not in text and "공고 원문 보기" not in html


def test_html_is_escaped():
    _, _, html = render(student_name="<script>x</script>", name='A "B" <i>')
    assert "<script>" not in html and "&lt;script&gt;" in html and "<i>" not in html


def test_links_follow_the_public_app_url(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://demo.example.org/")
    assert "https://demo.example.org/scholarships/" + SID in render()[1]


# ---------- 하루 1회 호출 ----------

def test_cron_endpoint_needs_the_token(db):
    assert client.post("/internal/deadline-alerts/run").status_code == 401
    assert client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": "wrong"}).status_code == 401


def test_cron_endpoint_is_disabled_without_a_token_setting(db, monkeypatch):
    monkeypatch.delenv("CRON_TOKEN")
    assert client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": "x"}).status_code == 503


def test_cron_endpoint_without_db_is_503(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("CRON_TOKEN", CRON)
    session.mark_ready(False)
    assert client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": CRON}).status_code == 503


def test_cron_endpoint_creates_alerts_for_everyone_and_sends_mail(db, now, with_email, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    scrap(S2)
    now.set(at(4))
    body = client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": CRON}).json()
    # 이메일이 없는 S2는 알림을 만들 때 이미 skipped로 기록되어 발송 단계에는 오지 않는다
    assert body == {"alerts_created": 2, "mail": {"sent": 1, "failed": 0, "skipped": 0, "not_configured": 0}, "mail_configured": True}
    assert len(calls) == 1  # 이메일이 있는 S1에게만
    assert {a["student_id"]: a["mail_status"] for a in alerts()} == {S1: "sent", S2: "skipped"}
    again = client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": CRON}).json()
    assert again["alerts_created"] == 0 and again["mail"]["sent"] == 0 and len(calls) == 1  # 몇 번 불러도 안전하다
    assert kinds(S1) == ["deadline_d7"] and kinds(S2) == ["deadline_d7"]


def test_cron_endpoint_without_mail_settings_reports_not_configured(db, now, with_email):
    scrap(S1)
    now.set(at(4))
    body = client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": CRON}).json()
    assert body["mail_configured"] is False and body["mail"]["not_configured"] == 1 and body["alerts_created"] == 1


def test_students_without_alerts_are_not_touched(db, now):
    scrap(S1, alert=False)
    now.set(at(4))
    assert client.post("/internal/deadline-alerts/run", headers={"X-Cron-Token": CRON}).json()["alerts_created"] == 0


# ---------- 관리자: 상태·테스트 발송 ----------

def test_admin_alert_endpoints_need_the_admin_token(db):
    assert client.get("/admin/alerts").status_code == 401
    assert client.post("/admin/alerts/test-send", json={"to": "a@b.co", "scholarship_id": SID}).status_code == 401
    assert client.post("/admin/alerts/run").status_code == 401


def test_admin_status_never_shows_the_api_key(db, auth, monkeypatch):
    configure(monkeypatch, "brevo")
    body = client.get("/admin/alerts", headers=auth).json()
    assert body["mail"] == {"provider": "brevo", "configured": True, "api_key_set": True, "from_set": True}
    assert SECRET_KEY not in json.dumps(body) and body["counts"] == {"pending": 0, "sent": 0, "failed": 0, "skipped": 0}


def test_admin_status_when_not_configured(db, auth):
    body = client.get("/admin/alerts", headers=auth).json()
    assert body["mail"] == {"provider": "", "configured": False, "api_key_set": False, "from_set": False}


def test_admin_status_lists_recent_alerts(db, auth, now):
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    body = client.get("/admin/alerts", headers=auth).json()
    assert body["counts"]["skipped"] == 1 and body["recent"][0]["stage"] == "d7" and body["recent"][0]["mail_error"] == "no_email"


def test_test_send_without_settings_shows_a_preview_only(db, auth):
    body = client.post("/admin/alerts/test-send", json={"to": "team@example.com", "scholarship_id": SID, "stage": "d1"}, headers=auth).json()
    assert body["status"] == "not_configured" and "내일 마감" in body["subject"] and BASE[SID].name in body["preview"]
    assert "team@example.com" not in json.dumps(body)


def test_test_send_sends_one_mail_and_logs_nothing(db, auth, monkeypatch):
    configure(monkeypatch)
    calls = fake_mail_api(monkeypatch)
    body = client.post("/admin/alerts/test-send", json={"to": "team@example.com", "scholarship_id": SID}, headers=auth).json()
    assert body["status"] == "sent" and body["message_id"] == "msg-1" and len(calls) == 1
    assert json.loads(calls[0].content)["to"] == ["team@example.com"]
    assert alerts() == []  # 테스트 발송은 발송 기록을 남기지 않는다


def test_test_send_reports_a_provider_error(db, auth, monkeypatch):
    configure(monkeypatch)
    fake_mail_api(monkeypatch, lambda r: httpx.Response(401, json={"message": "API key is invalid"}))
    body = client.post("/admin/alerts/test-send", json={"to": "team@example.com", "scholarship_id": SID}, headers=auth).json()
    assert body["status"] == "failed" and body["error"] == "HTTP 401: API key is invalid"


def test_test_send_validates_input(db, auth):
    assert client.post("/admin/alerts/test-send", json={"to": "not-an-email", "scholarship_id": SID}, headers=auth).status_code == 422
    assert client.post("/admin/alerts/test-send", json={"to": "a@b.co", "scholarship_id": "EX-9999-999"}, headers=auth).status_code == 404
    assert client.post("/admin/alerts/test-send", json={"to": "a@b.co", "scholarship_id": SID, "stage": "d3"}, headers=auth).status_code == 422


def test_admin_can_run_the_daily_job_now(db, auth, now):
    scrap(S1)
    now.set(at(4))
    body = client.post("/admin/alerts/run", headers=auth).json()
    assert body["alerts_created"] == 1 and body["mail_configured"] is False


def test_unavailable_without_db(auth, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    session.mark_ready(False)
    token, _ = __import__("app.services.admin_auth", fromlist=["x"]).issue_token()
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/admin/alerts", headers=headers).status_code == 503
    assert client.post("/admin/alerts/run", headers=headers).status_code == 503


def test_mail_is_not_sent_after_the_student_turned_alerts_off(db, now, with_email, monkeypatch):
    configure(monkeypatch, "resend")
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    client.delete(f"/scraps/{SID}", params={"student_id": S1})  # 메일이 나가기 전에 스크랩 해제
    result = deadline_alerts.send_pending_mails(at(4))
    assert result["sent"] == 0 and result["skipped"] == 1 and calls == []
    assert alerts(S1)[0]["mail_error"] == "alert_off"


def test_mail_with_an_old_deadline_is_not_sent_after_the_deadline_changed(db, now, with_email, monkeypatch, auth):
    configure(monkeypatch, "resend")
    calls = fake_mail_api(monkeypatch)
    scrap(S1)
    now.set(at(4))
    inbox(S1)
    data = fields_from_scholarship(BASE[SID]).model_dump()
    data["deadline_foundation"] = "2026-12-30T23:59"  # 알림 단계(7일 이내)를 벗어나게 연장
    client.put(f"/admin/scholarships/{SID}/draft", json=data, headers=auth)
    client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth)
    result = deadline_alerts.send_pending_mails(at(4))
    assert result["sent"] == 0 and calls == []
    assert [a["mail_error"] for a in alerts(S1) if a["mail_status"] == "skipped"] == ["deadline_changed"]
