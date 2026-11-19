"""맞춤 리스트·/dday 테스트

담당: ① 백엔드·판정
"""
from datetime import datetime
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.judge_models import JudgeStatus
from app.main import app
from app.services.dates import KST
from app.services.listing import build_list

client = TestClient(app)
NOW = datetime(2026, 11, 19, 10, 0, tzinfo=KST)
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
    assert _ids(build_list(STUDENT, "S", data, now=NOW)) == ["soon", "late", "unk", "no"]


def test_closed_and_no_deadline_go_last_within_status():
    data = [_sch("none", OK), _sch("closed", OK, "2026-11-01"), _sch("open", OK, "2026-12-01")]
    res = build_list(STUDENT, "S", data, now=NOW)
    assert _ids(res) == ["open", "none", "closed"]
    assert [i.closed for i in res.items] == [False, False, True]


def test_deadline_today_is_not_closed():
    res = build_list(STUDENT, "S", [_sch("d", OK, "2026-11-19")], now=NOW)
    assert res.items[0].closed is False and res.items[0].dday == "D-DAY"


def test_deadline_time_passed_is_closed():
    res = build_list(STUDENT, "S", [_sch("d", OK, "2026-11-19T09:00")], now=NOW)
    assert res.items[0].closed is True and res.items[0].dday == "마감"


def test_earliest_open_deadline_used():
    data = [_sch("a", OK, "2026-11-10", "2026-12-30"), _sch("b", OK, "2026-12-01")]
    res = build_list(STUDENT, "S", data, now=NOW)
    assert _ids(res) == ["b", "a"]
    a = res.items[1]  # 교내는 지났고 재단만 남음 -> 대표 라벨은 재단 기준
    assert (a.dday, a.closed) == ("D-41", False)
    assert a.dday_school.closed is True and a.dday_foundation.label == "D-41"


def test_school_and_foundation_dday_are_separate():
    res = build_list(STUDENT, "S", [_sch("x", OK, "2026-11-22", "2026-12-01")], now=NOW)
    item = res.items[0]
    assert (item.dday_school.label, item.dday_foundation.label, item.dday) == ("D-3", "D-12", "D-3")


def test_no_deadline_has_no_dday():
    item = build_list(STUDENT, "S", [_sch("x", OK)], now=NOW).items[0]
    assert item.dday is None and item.dday_school is None and item.dday_foundation is None


def test_status_filter_keeps_full_counts():
    data = [_sch("a", OK, "2026-12-01"), _sch("b", NO, "2026-12-01")]
    res = build_list(STUDENT, "S", data, now=NOW, status=JudgeStatus.ELIGIBLE)
    assert _ids(res) == ["a"]
    assert res.counts[JudgeStatus.ELIGIBLE] == 1 and res.counts[JudgeStatus.INELIGIBLE] == 1


def test_list_api():
    res = client.get("/list", params={"student_id": "VS-001"})
    assert res.status_code == 200
    body = res.json()
    demo = next(i for i in body["items"] if i["scholarship_id"] == "DEMO-SCH-001")
    assert demo["status"] == "eligible" and demo["deadline_school"] == "2026-12-31"
    assert demo["dday_school"]["deadline"] == "2026-12-31" and "dday" in demo
    assert body["counts"]["eligible"] >= 1


def test_list_api_filter_and_errors():
    res = client.get("/list", params={"student_id": "VS-003", "status": "eligible"})
    assert res.status_code == 200 and res.json()["items"] == []
    assert client.get("/list", params={"student_id": "VS-999"}).status_code == 404
    assert client.get("/list", params={"student_id": "VS-001", "status": "bogus"}).status_code == 422


def test_dday_api():
    res = client.get("/dday", params={"scholarship_id": "DEMO-SCH-001"})
    assert res.status_code == 200
    body = res.json()
    assert body["school"]["deadline"] == "2026-12-31"
    assert body["foundation"]["deadline"] == "2027-01-10"
    assert set(body["school"]) == {"deadline", "days_left", "closed", "label"}


def test_dday_api_404():
    assert client.get("/dday", params={"scholarship_id": "NOPE"}).status_code == 404
