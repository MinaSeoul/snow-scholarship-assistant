"""공고명·기관명 검색 테스트 (/list의 q, 관리자 대기열 검색과 같은 규칙)

담당: B 학생 목록
"""
from datetime import datetime

from fastapi.testclient import TestClient
from scholarship_factory import cond, make, student

from app.main import app
from app.services.dates import KST
from app.services.listing import (
    SCHOOL_NAME, build_list, filter_and_page, matches_scholarship, matches_text, normalize_query, organization_index,
)

client = TestClient(app)
NOW = datetime(2026, 11, 19, 10, 0, tzinfo=KST)
OK = [cond("enrollment_status", "==", "재학")]
NO = [cond("enrollment_status", "==", "휴학")]


def _sch(sid, name, conds=OK, *, source="internal", org="학생지원센터"):
    sch = make(conds, sid=sid, source=source, school="2026-11-25T23:59:00+09:00")
    return sch.model_copy(update={"name": name, "organization": org})


DATA = [
    _sch("a", "숙명 성적우수 장학금"),
    _sch("b", "눈꽃 생활비 장학금", NO),
    _sch("c", "SNOW Global Scholarship", source="external", org="스노우 글로벌 재단"),
    _sch("d", "숙명동문회 장학금", NO, source="external", org="숙명여자대학교 총동문회"),
    _sch("e", "제6기 장학생 선발", source="external", org="(재)인제군장학회"),
]
LISTING = build_list(student(), "S", DATA, now=NOW)
ORGS = organization_index(DATA)


def _ids(res):
    return [i.scholarship_id.removeprefix("DEMO-") for i in res.items]


def test_normalize_query():
    assert normalize_query(None) is None
    assert normalize_query("   ") is None
    assert normalize_query("  숙명 장학 ") == "숙명장학"
    assert normalize_query("SNOW") == "snow"
    assert normalize_query("(재)인제") == "재단인제"


def test_partial_match_ignores_spaces_and_case():
    assert matches_text("숙명 성적우수 장학금", normalize_query("성적우수"))
    assert matches_text("숙명 성적우수 장학금", normalize_query("숙명성적"))
    assert matches_text("SNOW Global Scholarship", normalize_query("global scholar"))
    assert not matches_text("눈꽃 생활비 장학금", normalize_query("숙명"))
    assert not matches_text(None, normalize_query("숙명"))


def test_foundation_abbreviation_counts_as_foundation():
    assert matches_text("(재)인제군장학회", normalize_query("재단"))
    assert matches_text("(재)인제군장학회", normalize_query("재단 인제"))
    assert matches_text("(재)인제군장학회", normalize_query("(재)인제"))
    assert matches_text("(재)인제군장학회", normalize_query("인제군장학회"))


def test_internal_scholarships_match_school_name():
    assert ORGS["DEMO-a"] == ["학생지원센터", SCHOOL_NAME]
    assert ORGS["DEMO-c"] == ["스노우 글로벌 재단"]  # 교외 공고에는 학교 이름을 더하지 않는다
    assert matches_scholarship(normalize_query("숙명여자대학교"), "눈꽃 생활비 장학금", ORGS["DEMO-b"])
    assert not matches_scholarship(normalize_query("숙명여자대학교"), "SNOW Global Scholarship", ORGS["DEMO-c"])


def test_search_matches_name_or_organization():
    # 공고명(a), 교내 학교 이름(a·b), 기관명 부분 일치(d)
    assert sorted(_ids(filter_and_page(LISTING, q="숙명", organizations=ORGS))) == ["a", "b", "d"]
    assert sorted(_ids(filter_and_page(LISTING, q="학생지원", organizations=ORGS))) == ["a", "b"]
    # 재단: 기관명에 "재단"(c)과 "(재)"(e)
    assert sorted(_ids(filter_and_page(LISTING, q="재단", organizations=ORGS))) == ["c", "e"]
    # 기관 정보를 주지 않으면 공고명만 찾는다
    assert sorted(_ids(filter_and_page(LISTING, q="숙명"))) == ["a", "d"]


def test_search_filters_items_and_counts():
    res = filter_and_page(LISTING, q="동문회", organizations=ORGS)
    assert _ids(res) == ["d"]
    assert res.total == 1
    assert res.filtered_counts == {"eligible": 0, "needs_check": 0, "ineligible": 1}
    assert res.counts == LISTING.counts  # 전체 개수는 그대로


def test_search_with_other_filters_and_status():
    assert _ids(filter_and_page(LISTING, q="숙명", organizations=ORGS, source="external")) == ["d"]
    assert _ids(filter_and_page(LISTING, q="숙명", organizations=ORGS, status="eligible")) == ["a"]


def test_empty_query_means_no_search():
    assert filter_and_page(LISTING, q="  ").total == len(DATA)
    assert filter_and_page(LISTING, q=None).total == len(DATA)


def test_no_result_has_one_empty_page():
    res = filter_and_page(LISTING, q="없는공고", page=3, size=10)
    assert res.items == [] and res.total == 0
    assert res.page == 1 and res.total_pages == 1


def test_search_with_pagination():
    many = [_sch(f"s{i}", f"검색 대상 {i}") for i in range(12)] + [_sch("x", "다른 공고")]
    listing = build_list(student(), "S", many, now=NOW)
    first = filter_and_page(listing, q="검색대상", page=1, size=10)
    second = filter_and_page(listing, q="검색대상", page=2, size=10)
    assert first.total == 12 and first.total_pages == 2
    assert len(first.items) == 10 and len(second.items) == 2
    assert not set(_ids(first)) & set(_ids(second))


def test_api_accepts_q():
    sid = client.get("/mock-portal/students").json()[0]["student_id"]
    full = client.get("/list", params={"student_id": sid}).json()
    name = full["items"][0]["name"]
    res = client.get("/list", params={"student_id": sid, "q": f"  {name}  ", "page": 1}).json()
    assert res["total"] >= 1
    assert all(name.replace(" ", "") in item["name"].replace(" ", "") for item in res["items"])
    none = client.get("/list", params={"student_id": sid, "q": "존재하지않는공고명xyz", "page": 1}).json()
    assert none["total"] == 0 and none["items"] == []
    # 교내 공고는 학교 이름으로 모두 찾을 수 있다
    school = client.get("/list", params={"student_id": sid, "q": "숙명여자대학교", "source": "internal"}).json()
    internal = client.get("/list", params={"student_id": sid, "source": "internal"}).json()
    assert school["total"] == internal["total"]
    assert client.get("/list", params={"student_id": sid, "q": "가" * 101}).status_code == 422
