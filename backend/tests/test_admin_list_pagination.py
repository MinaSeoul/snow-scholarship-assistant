"""관리자 검수 대기열 필터·페이지 테스트 (/admin/scholarships의 state·source·q·page·size)

DB가 필요한 API는 test_admin과 같은 방식(SQLite 파일 DB)으로 돌린다.

담당: B 학생 목록·검색
"""
import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.routers.admin import AdminListItem, AdminListResponse, filter_admin_list

client = TestClient(app)
PASSWORD = "test-pass-123"


def _item(sid, state="approved", source="internal", name=None):
    return AdminListItem(
        scholarship_id=sid, name=name or f"공고 {sid}", source=source, state=state,
        visible_to_students=state in ("approved", "changed"), has_draft=False,
        last_verified_at=None, changed_at=None, deadline_school=None, deadline_foundation=None,
    )


def _listing(items):
    counts = {"pending": 0, "approved": 0, "changed": 0, "needs_check": 0}
    for item in items:
        counts[item.state] += 1
    return AdminListResponse(count=len(items), counts=counts, notification_jobs={}, items=items)


def _ids(res):
    return [i.scholarship_id for i in res.items]


ITEMS = [
    _item("B", "approved"),
    _item("A", "approved"),
    _item("C", "pending", source="external", name="외부 재단 장학금"),
    _item("D", "changed"),
    _item("E", "needs_check", source="external"),
]


# ---------- 정렬·페이지 ----------

def test_without_page_returns_everything_in_state_order():
    res = filter_admin_list(_listing(ITEMS))
    assert _ids(res) == ["C", "D", "E", "A", "B"]  # 미검수 → 변경됨 → 확인 필요 → 승인, 같으면 id 순
    assert res.total == 5 and (res.page, res.size, res.total_pages) == (None, None, None)


def test_pages_follow_full_order():
    full = _ids(filter_admin_list(_listing(ITEMS)))
    pages = [_ids(filter_admin_list(_listing(ITEMS), page=p, size=2)) for p in (1, 2, 3)]
    assert pages[0] + pages[1] + pages[2] == full
    assert filter_admin_list(_listing(ITEMS), page=2, size=2).total_pages == 3


def test_page_past_the_end_returns_last_page():
    res = filter_admin_list(_listing(ITEMS), page=9, size=2)
    assert res.page == 3 and _ids(res) == ["B"]


def test_empty_result_has_one_page():
    res = filter_admin_list(_listing([]), page=1)
    assert (res.items, res.total, res.page, res.total_pages) == ([], 0, 1, 1)


# ---------- 필터 ----------

def test_period_filter():
    items = [_item("A"), _item("B").model_copy(update={"closed": True})]
    assert _ids(filter_admin_list(_listing(items), period="open")) == ["A"]
    res = filter_admin_list(_listing(items), period="closed")
    assert _ids(res) == ["B"] and res.filtered_counts["approved"] == 1
    assert _ids(filter_admin_list(_listing(items))) == ["A", "B"]


def test_state_filter_and_counts():
    res = filter_admin_list(_listing(ITEMS), state="approved", source="internal")
    assert _ids(res) == ["A", "B"] and res.total == 2
    assert res.filtered_counts == {"pending": 0, "approved": 2, "changed": 1, "needs_check": 0}
    assert res.counts == {"pending": 1, "approved": 2, "changed": 1, "needs_check": 1}  # 전체 기준은 그대로


def test_draft_filter_collects_unpublished_and_edited():
    items = [_item("A"), _item("B", "pending"), _item("C", "changed"), _item("D", "needs_check")]
    assert _ids(filter_admin_list(_listing(items), state="draft")) == ["B", "C"]


def test_search_matches_id_and_name_case_insensitive():
    assert _ids(filter_admin_list(_listing(ITEMS), q="  외부 재단 ")) == ["C"]
    assert _ids(filter_admin_list(_listing(ITEMS), q="e")) == ["E"]  # id 소문자로도 찾음
    assert _ids(filter_admin_list(_listing(ITEMS), q="없는 공고")) == []


def test_search_matches_organization_like_student_list():
    orgs = {"A": ["학생지원센터", "숙명여자대학교"], "E": ["(재)인제군장학회"]}
    assert _ids(filter_admin_list(_listing(ITEMS), q="인제군", organizations=orgs)) == ["E"]
    assert _ids(filter_admin_list(_listing(ITEMS), q="재단", organizations=orgs)) == ["C", "E"]  # 공고명 C, (재) E
    assert _ids(filter_admin_list(_listing(ITEMS), q="숙명여자대학교", organizations=orgs)) == ["A"]


# ---------- API ----------

@pytest.fixture
def auth(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", PASSWORD)
    monkeypatch.delenv("ADMIN_ID", raising=False)
    monkeypatch.delenv("ADMIN_SECRET", raising=False)
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": PASSWORD}).json()["token"]
    yield {"Authorization": f"Bearer {token}"}
    session.mark_ready(False)
    session._engine_for.cache_clear()


def test_admin_list_api_paging(auth):
    full = client.get("/admin/scholarships", headers=auth).json()
    assert full["page"] is None and full["total"] == full["count"] == len(full["items"])
    first = client.get("/admin/scholarships", params={"page": 1, "size": 10}, headers=auth).json()
    second = client.get("/admin/scholarships", params={"page": 2, "size": 10}, headers=auth).json()
    ids = [i["scholarship_id"] for i in first["items"] + second["items"]]
    assert ids == [i["scholarship_id"] for i in full["items"][:20]]
    assert first["total_pages"] == -(-full["count"] // 10)


def test_admin_list_api_validates_params(auth):
    for params in ({"page": 0}, {"page": 1, "size": 101}, {"state": "done"}, {"source": "both"}):
        assert client.get("/admin/scholarships", params=params, headers=auth).status_code == 422


def test_admin_list_api_filters_by_state_and_period(auth):
    def total(**params):
        return client.get("/admin/scholarships", params=params, headers=auth).json()["total"]

    full = client.get("/admin/scholarships", headers=auth).json()
    for state, n in full["counts"].items():
        assert total(state=state) == n
    assert all(item["last_verified_at"] for item in full["items"])
    assert total(period="open") + total(period="closed") == full["count"]
