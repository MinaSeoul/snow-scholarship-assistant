"""예년 시기 API(/history) 테스트

담당: ① 백엔드·판정
"""
from datetime import date

import pytest
from fastapi.testclient import TestClient
from scholarship_factory import make

from app.main import app
from app.models import HistoryRow
from app.services import history as h

client = TestClient(app)
TODAY = date(2026, 11, 29)


def row(group="G", name="공고", start=None, posted=None, end=None, source="external"):
    return HistoryRow(group_id=group, name=name, source=source, recruit_start=start, posted_at=posted,
                      recruit_end=end, source_url="https://example.com")


def sch(group="G", rolling=False, posted=None, start=None):
    base = make([], sid="H-1")
    update = {"group_id": group, "rolling": rolling, "posted_at": posted}
    if start:
        update["recruit_start"] = start
    return base.model_copy(update=update)


@pytest.fixture
def rows(monkeypatch):
    def put(*items):
        monkeypatch.setattr(h, "_load_rows", lambda: tuple(items))
    return put


def test_base_date_prefers_recruit_start_then_posted_at():
    assert h.base_of(row(start=date(2025, 3, 1), posted=date(2025, 2, 1))) == (date(2025, 3, 1), "recruit_start")
    assert h.base_of(row(posted=date(2025, 2, 1))) == (date(2025, 2, 1), "posted_at")
    assert h.base_of(row(end=date(2025, 4, 1))) is None


def test_no_rows_means_no_history(rows):
    rows(row(group="OTHER", posted=date(2025, 9, 1)))
    r = h.build_history(sch(), TODAY)
    assert r.status == "no_history" and h.describe(r) == "지난 공고 없음"


def test_rolling_is_not_calculated(rows):
    rows(row(posted=date(2025, 9, 1)))
    r = h.build_history(sch(rolling=True), TODAY)
    assert r.status == "rolling" and r.rounds == [] and h.describe(r) == "연중 수시 모집"


def test_current_year_rows_are_not_history(rows):
    rows(row(posted=date(2026, 9, 1)), row(posted=date(2027, 1, 1)))
    assert h.build_history(sch(), TODAY).status == "no_history"


def test_reference_year_follows_notice_date_over_today(rows):
    rows(row(posted=date(2025, 9, 20)))
    # 2026년 게시 공고의 예년은 2025년 이하
    assert h.build_history(sch(posted=date(2026, 10, 2)), TODAY).status == "has_history"
    # 2025년 게시 공고라면 2025년 줄은 올해라서 뺀다
    assert h.build_history(sch(posted=date(2025, 9, 25)), TODAY).status == "no_history"


def test_window_is_last_three_years(rows):
    rows(row(posted=date(2022, 9, 1)), row(posted=date(2023, 9, 1)), row(posted=date(2025, 9, 1)))
    r = h.build_history(sch(), TODAY)
    assert [x.base_date.year for x in r.rounds] == [2025, 2023]  # 2022는 4년 전이라 제외
    assert (r.from_year, r.to_year) == (2023, 2025)


def test_one_round_says_last_year(rows):
    rows(row(posted=date(2025, 9, 20)))
    assert h.describe(h.build_history(sch(), TODAY)) == "작년 9월 20일 공고 게시"


def test_one_round_two_years_ago_names_year(rows):
    rows(row(start=date(2024, 3, 5)))
    assert h.describe(h.build_history(sch(), TODAY)) == "2024년 3월 5일 모집 시작"


def test_month_range_when_one_round_per_year(rows):
    rows(row(posted=date(2023, 9, 21)), row(start=date(2024, 10, 1)), row(posted=date(2025, 11, 5)))
    r = h.build_history(sch(), TODAY)
    assert (r.typical.month_from, r.typical.month_to, r.typical.years) == (9, 11, [2023, 2024, 2025])
    assert h.describe(r) == "최근 3년 모두 9월~11월에 있었어요"


def test_same_month_says_single_month(rows):
    rows(row(posted=date(2024, 9, 1)), row(posted=date(2025, 9, 20)))
    assert h.describe(h.build_history(sch(), TODAY)) == "최근 3년 중 2년(2024년·2025년)은 9월에 있었어요"


def test_two_rounds_in_one_year_are_not_merged_into_range(rows):
    rows(row(name="1학기", start=date(2025, 3, 2)), row(name="2학기", start=date(2025, 9, 1)), row(posted=date(2024, 3, 4)))
    r = h.build_history(sch(), TODAY)
    assert r.typical is None and r.multi_round_years == [2025]
    assert h.describe(r) == "해마다 여러 번 열렸어요 (2025년 3월·9월, 2024년 3월)"


def test_rows_without_base_date_are_skipped(rows):
    rows(row(end=date(2025, 11, 1)))
    assert h.build_history(sch(), TODAY).status == "no_history"


# ---------- API ----------

def test_api_unknown_scholarship_404():
    assert client.get("/history", params={"scholarship_id": "EX-9999-999"}).status_code == 404


def test_api_requires_scholarship_id():
    assert client.get("/history").status_code == 422


def test_api_response_for_real_notice():
    res = client.get("/history", params={"scholarship_id": "EX-2026-022"})  # 대산농촌재단
    assert res.status_code == 200
    body = res.json()
    assert body["group_id"] == "DAESAN-SCHOLARSHIP"
    assert body["status"] == "has_history"
    assert all(r["date"] and r["basis"] in ("recruit_start", "posted_at") for r in body["rounds"])
    assert all(r["date"][:4] < str(body["reference_year"]) for r in body["rounds"])
    assert body["rounds"] == sorted(body["rounds"], key=lambda r: r["date"], reverse=True)


def test_every_real_notice_gets_a_valid_answer():
    from app.services.scholarships import load_scholarships

    for item in load_scholarships().items:
        res = client.get("/history", params={"scholarship_id": item.id})
        assert res.status_code == 200, item.id
        body = res.json()
        assert body["status"] in ("has_history", "no_history", "rolling")
        assert body["message"]
        assert (body["status"] == "has_history") == bool(body["rounds"])
