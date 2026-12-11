"""맞춤 리스트 필터·페이지 테스트 (/list의 source·category·exclude_closed·sort·page·size)

담당: B 학생 목록
"""
from datetime import datetime

from fastapi.testclient import TestClient
from scholarship_factory import cond, make, manual, student

from app.main import app
from app.services.dates import KST
from app.services.listing import build_list, filter_and_page

client = TestClient(app)
NOW = datetime(2026, 11, 19, 10, 0, tzinfo=KST)
STUDENT = student()
OK = [cond("enrollment_status", "==", "재학")]   # 지원 가능
NO = [cond("enrollment_status", "==", "휴학")]   # 미충족
UNK = [manual("면담 결과")]                       # 확인 필요


def when(text):
    if text is None:
        return None
    return f"{text}T23:59:00+09:00" if len(text) == 10 else f"{text}:00+09:00"


def _sch(sid, conds, school=None, *, source="internal", category="성적", rolling=False):
    sch = make(conds, sid=sid, source=source, school=when(school))
    return sch.model_copy(update={"category": category, "rolling": rolling})


def _ids(res):
    return [i.scholarship_id.removeprefix("DEMO-") for i in res.items]


def _listing(data):
    return build_list(STUDENT, "S", data, now=NOW)


# 지원 가능 6건(마감 11/20~11/25) → 확인 필요 2건 → 미충족 2건, 추천순 그대로 10건
TEN = [_sch(f"ok{i}", OK, f"2026-11-{20 + i}") for i in range(6)] + [
    _sch("unk0", UNK, "2026-11-21"),
    _sch("unk1", UNK, "2026-11-22"),
    _sch("no0", NO, "2026-11-20"),
    _sch("no1", NO, "2026-11-21"),
]


# ---------- 페이지 ----------

def test_without_page_returns_everything():
    res = filter_and_page(_listing(TEN))
    assert len(res.items) == 10 and res.total == 10
    assert (res.page, res.size, res.total_pages) == (None, None, None)


def test_pages_follow_full_order():
    full = _ids(filter_and_page(_listing(TEN)))
    pages = [_ids(filter_and_page(_listing(TEN), page=p, size=4)) for p in (1, 2, 3)]
    assert pages[0] + pages[1] + pages[2] == full  # 판정·정렬을 전체로 먼저 하고 자른다
    assert [len(p) for p in pages] == [4, 4, 2]


def test_page_meta():
    res = filter_and_page(_listing(TEN), page=2, size=4)
    assert (res.page, res.size, res.total, res.total_pages) == (2, 4, 10, 3)


def test_page_past_the_end_returns_last_page():
    res = filter_and_page(_listing(TEN), page=99, size=4)
    assert res.page == 3 and _ids(res) == ["no0", "no1"]


def test_empty_result_has_one_page():
    res = filter_and_page(_listing([]), page=1, size=10)
    assert (res.items, res.total, res.page, res.total_pages) == ([], 0, 1, 1)


# ---------- 필터 ----------

def test_status_filter_then_page():
    res = filter_and_page(_listing(TEN), status="eligible", page=2, size=4)
    assert _ids(res) == ["ok4", "ok5"] and res.total == 6 and res.total_pages == 2


def test_filtered_counts_ignore_status_but_follow_other_filters():
    data = [
        _sch("a", OK, "2026-11-25", source="internal"),
        _sch("b", UNK, "2026-11-25", source="external"),
        _sch("c", NO, "2026-11-25", source="external"),
    ]
    res = filter_and_page(_listing(data), status="eligible", source="external")
    assert res.filtered_counts == {"eligible": 0, "needs_check": 1, "ineligible": 1}
    assert res.counts == {"eligible": 1, "needs_check": 1, "ineligible": 1}  # 필터 전 전체 기준은 그대로
    assert res.items == [] and res.total == 0


def test_category_filter_and_category_options():
    data = [
        _sch("a", OK, "2026-11-25", category="생활"),
        _sch("b", OK, "2026-11-26", category="성적"),
        _sch("c", OK, "2026-11-27", category="기타"),
    ]
    res = filter_and_page(_listing(data), category="생활")
    assert _ids(res) == ["a"]
    assert res.categories == ["성적", "생활", "기타"]  # 필터와 상관없이 전체 공고 기준, 정해진 순서


def test_period_filter():
    data = [_sch("open", OK, "2026-11-25"), _sch("closed", OK, "2026-11-01"), _sch("none", OK)]
    assert _ids(filter_and_page(_listing(data), period="closed")) == ["closed"]
    res = filter_and_page(_listing(data), period="open")
    assert sorted(_ids(res)) == ["none", "open"] and res.filtered_counts["eligible"] == 2


def test_exclude_closed():
    data = [_sch("open", OK, "2026-11-25"), _sch("closed", OK, "2026-11-01")]
    res = filter_and_page(_listing(data), exclude_closed=True)
    assert _ids(res) == ["open"] and res.filtered_counts["eligible"] == 1


# ---------- 마감 임박순 ----------

def test_deadline_sort_mixes_statuses():
    data = [
        _sch("ok_late", OK, "2026-12-20"),
        _sch("no_soon", NO, "2026-11-20"),
        _sch("unk_mid", UNK, "2026-11-25"),
    ]
    assert _ids(filter_and_page(_listing(data), sort="deadline")) == ["no_soon", "unk_mid", "ok_late"]


def test_deadline_sort_uses_time_and_puts_rolling_then_closed_last():
    data = [
        _sch("closed", OK, "2026-11-01"),
        _sch("rolling", OK, "2026-12-31", rolling=True),
        _sch("none", OK),
        _sch("evening", OK, "2026-11-25T18:00"),
        _sch("morning", OK, "2026-11-25T09:00"),
    ]
    ids = _ids(filter_and_page(_listing(data), sort="deadline"))
    assert ids[:2] == ["morning", "evening"]
    assert set(ids[2:4]) == {"rolling", "none"} and ids[4] == "closed"


# ---------- API ----------

def test_list_api_paging():
    full = client.get("/list", params={"student_id": "VS-0001"}).json()
    assert full["page"] is None and full["total"] == len(full["items"])
    first = client.get("/list", params={"student_id": "VS-0001", "page": 1, "size": 5}).json()
    second = client.get("/list", params={"student_id": "VS-0001", "page": 2, "size": 5}).json()
    ids = [i["scholarship_id"] for i in first["items"] + second["items"]]
    assert ids == [i["scholarship_id"] for i in full["items"][:10]]
    assert first["total_pages"] == -(-full["total"] // 5)


def test_list_api_validates_params():
    base = {"student_id": "VS-0001"}
    assert client.get("/list", params={**base, "page": 0}).status_code == 422
    assert client.get("/list", params={**base, "page": 1, "size": 51}).status_code == 422
    assert client.get("/list", params={**base, "sort": "name"}).status_code == 422
    assert client.get("/list", params={**base, "category": "없는유형"}).status_code == 422
    assert client.get("/list", params={**base, "source": "both"}).status_code == 422
