"""맞춤 리스트·/dday 테스트

담당: ① 백엔드·판정
"""
from datetime import datetime

from fastapi.testclient import TestClient
from scholarship_factory import cond, make, manual, student

from app.main import app
from app.services.dates import KST
from app.services.listing import build_list

client = TestClient(app)
NOW = datetime(2026, 11, 19, 10, 0, tzinfo=KST)
STUDENT = student()
OK = [cond("enrollment_status", "==", "재학")]   # 지원 가능
NO = [cond("enrollment_status", "==", "휴학")]   # 미충족
UNK = [manual("면담 결과")]                       # 확인 필요


def when(text):
    """YYYY-MM-DD는 그날 밤 11시 59분으로, 시각이 있으면 그대로 (한국 시간)."""
    if text is None:
        return None
    return f"{text}T23:59:00+09:00" if len(text) == 10 else f"{text}:00+09:00"


def _sch(sid, conds, school=None, foundation=None):
    return make(conds, sid=sid, school=when(school), foundation=when(foundation))


def _ids(res):
    return [i.scholarship_id.removeprefix("DEMO-") for i in res.items]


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


def test_deadline_time_not_yet_passed_is_open():
    res = build_list(STUDENT, "S", [_sch("d", OK, "2026-11-19T12:00")], now=NOW)
    assert res.items[0].closed is False and res.items[0].dday == "D-DAY"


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
    res = build_list(STUDENT, "S", data, now=NOW, status="eligible")
    assert _ids(res) == ["a"]
    assert res.counts["eligible"] == 1 and res.counts["ineligible"] == 1


def test_item_carries_source_and_name():
    item = build_list(STUDENT, "S", [make(OK, sid="z", source="external")], now=NOW).items[0]
    assert (item.source, item.name) == ("external", "공고 z")


def test_warnings_are_passed_through():
    res = build_list(STUDENT, "S", [], now=NOW, warnings=["x.json: 건너뛰었어요"])
    assert res.warnings == ["x.json: 건너뛰었어요"]


def test_list_api():
    res = client.get("/list", params={"student_id": "VS-0001"})
    assert res.status_code == 200
    body = res.json()
    item = next(i for i in body["items"] if i["scholarship_id"] == "EX-2026-017")
    assert item["status"] == "needs_check" and item["deadline_foundation"] == "2026-11-13T23:59:00+09:00"
    assert item["dday_foundation"]["deadline"] == "2026-11-13T23:59:00+09:00" and "dday" in item
    assert len(body["items"]) == 31
    assert [i["scholarship_id"] for i in body["items"] if i["status"] == "eligible"] == ["EX-2026-012"] and body["counts"]["needs_check"] >= 1
    open_checks = [i for i in body["items"] if i["status"] == "needs_check" and not i["closed"]]
    keys = [(not i["summary"]["auto_cleared"], i["summary"]["to_check"]) for i in open_checks]
    assert keys == sorted(keys) and any(i["summary"]["auto_cleared"] for i in open_checks)
    assert body["warnings"] == []  # 저장소에 들어 있는 공고는 모두 읽혀야 한다


def test_list_api_filter_and_errors():
    res = client.get("/list", params={"student_id": "VS-0003", "status": "eligible"})
    assert res.status_code == 200
    assert all(item["status"] == "eligible" for item in res.json()["items"])
    assert client.get("/list", params={"student_id": "VS-9999"}).status_code == 404
    assert client.get("/list", params={"student_id": "VS-0001", "status": "bogus"}).status_code == 422


def test_dday_api():
    res = client.get("/dday", params={"scholarship_id": "EX-2026-017"})
    assert res.status_code == 200
    body = res.json()
    assert body["school"] is None
    assert body["foundation"]["deadline"] == "2026-11-13T23:59:00+09:00"
    assert set(body["foundation"]) == {"deadline", "days_left", "closed", "label"}


def test_dday_api_404():
    assert client.get("/dday", params={"scholarship_id": "NOPE"}).status_code == 404
