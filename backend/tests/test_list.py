"""맞춤 리스트 테스트

담당: ① 백엔드·판정
"""
from datetime import date
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.judge_models import JudgeStatus
from app.main import app
from app.services.listing import build_list

client = TestClient(app)
TODAY = date(2026, 11, 19)
STUDENT = SimpleNamespace(
    enrollment_status="재학", grade_year=3, gpa_prev=4.0, gpa_total=3.9, prev_semester_credits=16
)
OK, NO, UNK = {"enrollment_status": "재학"}, {"enrollment_status": "휴학"}, {"income_bracket_max": 3}


def _sch(sid, cond, school=None, foundation=None):
    return (
        "internal",
        {"id": sid, "name": sid, "conditions": cond,
         "deadline_school": school, "deadline_foundation": foundation},
    )


def _ids(res):
    return [i.scholarship_id for i in res.items]


def test_sorted_by_status_then_deadline():
    data = [
        _sch("no", NO, "2026-11-20"),
        _sch("late", OK, "2026-12-20"),
        _sch("unk", UNK, "2026-11-25"),
        _sch("soon", OK, "2026-11-22"),
    ]
    assert _ids(build_list(STUDENT, "S", data, today=TODAY)) == ["soon", "late", "unk", "no"]


def test_closed_and_no_deadline_go_last_within_status():
    data = [_sch("none", OK), _sch("closed", OK, "2026-11-01"), _sch("open", OK, "2026-12-01")]
    res = build_list(STUDENT, "S", data, today=TODAY)
    assert _ids(res) == ["open", "none", "closed"]
    assert [i.closed for i in res.items] == [False, False, True]


def test_deadline_today_is_not_closed():
    res = build_list(STUDENT, "S", [_sch("d", OK, "2026-11-19")], today=TODAY)
    assert res.items[0].closed is False


def test_earliest_open_deadline_used():
    data = [_sch("a", OK, "2026-11-10", "2026-12-30"), _sch("b", OK, "2026-12-01")]
    assert _ids(build_list(STUDENT, "S", data, today=TODAY)) == ["b", "a"]


def test_status_filter_keeps_full_counts():
    data = [_sch("a", OK, "2026-12-01"), _sch("b", NO, "2026-12-01")]
    res = build_list(STUDENT, "S", data, today=TODAY, status=JudgeStatus.ELIGIBLE)
    assert _ids(res) == ["a"]
    assert res.counts[JudgeStatus.ELIGIBLE] == 1 and res.counts[JudgeStatus.INELIGIBLE] == 1


def test_list_api():
    res = client.get("/list", params={"student_id": "VS-001"})
    assert res.status_code == 200
    body = res.json()
    demo = next(i for i in body["items"] if i["scholarship_id"] == "DEMO-SCH-001")
    assert demo["status"] == "eligible" and demo["deadline_school"] == "2026-12-31"
    assert body["counts"]["eligible"] >= 1


def test_list_api_filter_and_errors():
    res = client.get("/list", params={"student_id": "VS-003", "status": "eligible"})
    assert res.status_code == 200 and res.json()["items"] == []
    assert client.get("/list", params={"student_id": "VS-999"}).status_code == 404
    assert client.get("/list", params={"student_id": "VS-001", "status": "bogus"}).status_code == 422
