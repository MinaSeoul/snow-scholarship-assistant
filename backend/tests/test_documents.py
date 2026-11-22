"""제출 서류 체크리스트 테스트: 발급처 연결, 영업일 역산, 마감 기준 선택, 발급처 DB 읽기

담당: ① 백엔드·판정
"""
import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from scholarship_factory import make

from app.main import app
from app.models import Issuer
from app.services import documents as docs
from app.services.dates import KST
from app.services.documents import IssuerLoad, build_documents, load_issuers

client = TestClient(app)


def issuers(*items: dict) -> IssuerLoad:
    return IssuerLoad(items={i["id"]: Issuer.model_validate(i) for i in items})


CERT = {"id": "school-cert", "document": "재학증명서", "where": "교내", "how": "증명서 자동발급기", "lead_days": 1}
INCOME = {"id": "kosaf-income", "document": "소득분위 통지서", "where": "외부", "url": "https://example.org", "lead_days": 3}


def doc(name, *, required=True, issuer_id=None):
    return {"name": name, "required": required, "issuer_id": issuer_id}


def at(y, m, d, h=12):
    return datetime(y, m, d, h, 0, tzinfo=KST)


# --- 서류 종류 ------------------------------------------------------------

def test_self_prepared_document_has_no_issuer_and_no_date():
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("자기소개서")])
    item = build_documents(sch, issuers(CERT), now=at(2026, 12, 1)).documents[0]
    assert (item.kind, item.issuer, item.start_by, item.late) == ("self", None, None, False)


def test_known_issuer_is_attached_with_start_date():
    # 마감 금요일 12/11에서 영업일 3일 전 = 화요일 12/8
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("소득분위 통지서", issuer_id="kosaf-income")])
    item = build_documents(sch, issuers(INCOME), now=at(2026, 12, 1)).documents[0]
    assert item.kind == "issuer"
    assert item.issuer.where == "외부" and item.issuer.url == "https://example.org"
    assert item.start_by == "2026-12-08"
    assert item.days_until_start == 7
    assert item.late is False


def test_unknown_issuer_id_is_marked_and_not_calculated():
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("성적증명서", issuer_id="nope")])
    item = build_documents(sch, issuers(CERT), now=at(2026, 12, 1)).documents[0]
    assert (item.kind, item.issuer, item.start_by) == ("unknown_issuer", None, None)


def test_required_flag_and_order_are_kept():
    sch = make([], school="2026-12-11T17:00:00+09:00",
               documents=[doc("가", required=True), doc("나", required=False), doc("다")])
    res = build_documents(sch, issuers(), now=at(2026, 12, 1))
    assert [(d.name, d.required) for d in res.documents] == [("가", True), ("나", False), ("다", True)]


def test_no_documents_returns_empty_list():
    res = build_documents(make([], school="2026-12-11T17:00:00+09:00"), issuers(CERT), now=at(2026, 12, 1))
    assert res.documents == []


# --- 영업일 역산 ----------------------------------------------------------

def test_start_date_skips_weekend_and_holiday():
    # 마감 월요일 2026-10-12. 10/10(토)·10/11(일)·10/9(한글날)을 건너뛰고 영업일 3일 전 = 10/6
    sch = make([], school="2026-10-12T17:00:00+09:00", documents=[doc("소득분위 통지서", issuer_id="kosaf-income")])
    item = build_documents(sch, issuers(INCOME), now=at(2026, 10, 1)).documents[0]
    assert item.start_by == "2026-10-06"


def test_zero_lead_days_starts_on_deadline_day():
    zero = {**CERT, "lead_days": 0}
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("재학증명서", issuer_id="school-cert")])
    assert build_documents(sch, issuers(zero), now=at(2026, 12, 1)).documents[0].start_by == "2026-12-11"


def test_late_when_start_date_has_passed_but_deadline_has_not():
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("소득분위 통지서", issuer_id="kosaf-income")])
    res = build_documents(sch, issuers(INCOME), now=at(2026, 12, 10))  # 시작일 12/8이 이미 지남
    item = res.documents[0]
    assert item.late is True and item.days_until_start == -2 and res.closed is False


def test_today_is_the_start_date_is_not_late():
    sch = make([], school="2026-12-11T17:00:00+09:00", documents=[doc("소득분위 통지서", issuer_id="kosaf-income")])
    item = build_documents(sch, issuers(INCOME), now=at(2026, 12, 8)).documents[0]
    assert item.days_until_start == 0 and item.late is False


# --- 어느 마감을 기준으로 삼는가 -------------------------------------------

def test_earliest_open_deadline_is_the_basis():
    sch = make([], school="2026-12-11T17:00:00+09:00", foundation="2026-12-20T17:00:00+09:00",
               documents=[doc("재학증명서", issuer_id="school-cert")])
    res = build_documents(sch, issuers(CERT), now=at(2026, 12, 1))
    assert res.basis == "school" and res.basis_deadline == "2026-12-11T17:00:00+09:00"


def test_foundation_deadline_is_used_after_school_deadline_passed():
    # 재단 마감 12/18(금)이 아니라 12/20(일)이면 영업일 1일 전 = 12/18(금)
    sch = make([], school="2026-12-01T17:00:00+09:00", foundation="2026-12-20T17:00:00+09:00",
               documents=[doc("재학증명서", issuer_id="school-cert")])
    res = build_documents(sch, issuers(CERT), now=at(2026, 12, 5))
    assert res.basis == "foundation" and res.documents[0].start_by == "2026-12-18"


def test_all_deadlines_passed_means_closed_and_no_dates():
    sch = make([], school="2026-12-01T17:00:00+09:00", documents=[doc("재학증명서", issuer_id="school-cert")])
    res = build_documents(sch, issuers(CERT), now=at(2026, 12, 5))
    assert res.closed is True and res.basis is None
    assert (res.documents[0].start_by, res.documents[0].late) == (None, False)


def test_no_deadline_means_no_dates_and_not_closed():
    sch = make([], documents=[doc("재학증명서", issuer_id="school-cert")])
    res = build_documents(sch, issuers(CERT), now=at(2026, 12, 5))
    assert res.closed is False and res.basis is None and res.documents[0].start_by is None


# --- 발급처 DB 읽기 -------------------------------------------------------

def test_load_issuers_missing_file_is_empty(tmp_path):
    result = load_issuers(tmp_path / "none.json")
    assert result.items == {} and result.warnings == []


def test_load_issuers_empty_list_is_empty(tmp_path):
    path = tmp_path / "issuers.json"
    path.write_text("[]", encoding="utf-8")
    assert load_issuers(path).items == {}


def test_load_issuers_skips_bad_entries_with_warning(tmp_path):
    path = tmp_path / "issuers.json"
    bad = {"id": "bad", "document": "x", "where": "달나라"}
    path.write_text(json.dumps([CERT, bad, CERT], ensure_ascii=False), encoding="utf-8")
    result = load_issuers(path)
    assert list(result.items) == ["school-cert"]
    assert len(result.warnings) == 2
    assert "형식" in result.warnings[0] and "중복" in result.warnings[1]


@pytest.mark.parametrize("text", ["{not json", '{"id": "x"}'])
def test_load_issuers_broken_file_warns_and_returns_empty(tmp_path, text):
    path = tmp_path / "issuers.json"
    path.write_text(text, encoding="utf-8")
    result = load_issuers(path)
    assert result.items == {} and len(result.warnings) == 1


def test_issuer_warnings_are_passed_to_response():
    load = IssuerLoad(warnings=["issuers.json[0]: 형식이 달라 건너뛰었어요"])
    res = build_documents(make([], school="2026-12-11T17:00:00+09:00"), load, now=at(2026, 12, 1))
    assert res.warnings == ["issuers.json[0]: 형식이 달라 건너뛰었어요"]


# --- API ------------------------------------------------------------------

def test_documents_api_for_demo_scholarship(tmp_path, monkeypatch):
    path = tmp_path / "issuers.json"
    path.write_text(json.dumps([CERT, INCOME], ensure_ascii=False), encoding="utf-8")
    monkeypatch.setattr(docs, "ISSUERS_PATH", path)
    res = client.get("/documents", params={"scholarship_id": "DEMO-SCH-001"})
    assert res.status_code == 200
    body = res.json()
    assert body["scholarship_id"] == "DEMO-SCH-001"
    assert body["documents"], "데모 공고에는 서류가 있어야 해요"
    assert {d["kind"] for d in body["documents"]} <= {"self", "issuer", "unknown_issuer"}


def test_documents_api_works_without_issuer_db(tmp_path, monkeypatch):
    monkeypatch.setattr(docs, "ISSUERS_PATH", tmp_path / "missing.json")
    res = client.get("/documents", params={"scholarship_id": "DEMO-SCH-001"})
    assert res.status_code == 200
    assert all(d["start_by"] is None for d in res.json()["documents"])


def test_documents_api_404():
    assert client.get("/documents", params={"scholarship_id": "NOPE"}).status_code == 404
    assert client.get("/documents", params={"scholarship_id": "../x"}).status_code == 404
    assert client.get("/documents").status_code == 422
