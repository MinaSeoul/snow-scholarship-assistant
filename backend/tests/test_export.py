"""Markdown 내보내기(/export) 테스트

담당: ① 백엔드·판정
"""
from datetime import datetime

from fastapi.testclient import TestClient
from scholarship_factory import cond, make, manual, student

from app.main import app
from app.services.dates import KST
from app.services.documents import IssuerLoad
from app.models import Issuer
from app.services.export import _first_url, _short, build_export

client = TestClient(app)
NOW = datetime(2026, 11, 29, 10, 0, tzinfo=KST)
STUDENT = student()


def when(day):
    return f"{day}T23:59:00+09:00"


def sch(sid, conds, *, school=None, foundation=None, documents=None, **extra):
    s = make(conds, sid=sid, school=when(school) if school else None,
             foundation=when(foundation) if foundation else None, documents=documents)
    return s.model_copy(update=extra) if extra else s


OK = [cond("enrollment_status", "==", "재학")]
NO = [cond("enrollment_status", "==", "휴학")]
UNK = [manual("면담 결과")]


def run(items, **kw):
    return build_export(STUDENT, "VS-TEST", items, IssuerLoad(), now=NOW, **kw)


def test_candidates_exclude_ineligible_and_closed_by_default():
    items = [sch("no", NO, school="2026-12-20"), sch("closed", UNK, school="2026-11-01"),
             sch("open", UNK, school="2026-12-05")]
    result = run(items)
    assert result.scholarship_ids == ["DEMO-open"] and result.count == 1


def test_include_flags_add_ineligible_and_closed():
    items = [sch("no", NO, school="2026-12-20"), sch("closed", UNK, school="2026-11-01"),
             sch("open", UNK, school="2026-12-05")]
    assert set(run(items, include_closed=True, include_ineligible=True).scholarship_ids) == {
        "DEMO-no", "DEMO-closed", "DEMO-open"}


def test_explicit_ids_override_filters():
    items = [sch("no", NO, school="2026-12-20"), sch("open", UNK, school="2026-12-05")]
    assert run(items, scholarship_ids=["DEMO-no"]).scholarship_ids == ["DEMO-no"]


def test_order_follows_list_and_table_has_header():
    items = [sch("late", UNK, school="2026-12-25"), sch("soon", UNK, school="2026-12-02")]
    md = run(items).markdown
    assert "| 마감 | 장학금 | 판정 | 준비 서류 | 원문 |" in md
    assert md.index("공고 soon") < md.index("공고 late")
    assert "D-3 (2026-12-02)" in md


def test_status_text_never_claims_eligible_for_needs_check():
    md = run([sch("open", UNK, school="2026-12-05")]).markdown
    assert "확인 필요" in md and "직접 확인 1개" in md
    row = next(line for line in md.splitlines() if line.startswith("| D-"))
    assert "지원 가능" not in row.split(" | ")[2]  # 표의 판정 칸에는 지원 가능 단정이 없음


def test_empty_result_has_message_not_empty_table():
    result = run([sch("no", NO, school="2026-12-20")])
    assert result.count == 0 and "표시할 장학금이 없어요" in result.markdown and "| ---" not in result.markdown


def test_rolling_and_no_deadline_labels():
    md = run([sch("roll", UNK, rolling=True), sch("none", UNK)]).markdown
    assert "연중 수시" in md and "마감일 미정" in md


def test_table_cell_escapes_pipe_and_newline():
    s = sch("pipe", UNK, school="2026-12-05").model_copy(update={"name": "A|B\n장학금"})
    md = run([s]).markdown
    assert r"A\|B 장학금" in md


def test_documents_checklist_with_issuer_and_lead_time():
    issuers = IssuerLoad(items={"cert": Issuer(id="cert", document="증명서", where="교내", how="온라인", url="https://x.ac.kr/a(1)", lead_days=2)})
    docs = [{"name": "재학증명서 (최근 1개월)", "required": True, "issuer_id": "cert"},
            {"name": "자기소개서", "required": False, "issuer_id": None}]
    s = sch("doc", UNK, school="2026-12-10", documents=docs)
    md = build_export(STUDENT, "VS-TEST", [s], issuers, now=NOW).markdown
    assert "재학증명서 외 1" in md  # 표에서는 괄호 설명을 뗌
    assert "- [ ] 재학증명서 (최근 1개월) — 필수, 교내 발급, 온라인, 발급에 영업일 2일, 늦어도 12-08까지 발급 시작" in md
    assert "[발급처](https://x.ac.kr/a%281%29)" in md  # 괄호는 링크가 깨지지 않게 인코딩
    assert "- [ ] 자기소개서 — 선택, 직접 준비" in md


def test_short_and_first_url_helpers():
    assert _short("온라인 지원서 (기본사항 작성, essay 3개)") == "온라인 지원서"
    assert len(_short("가" * 40)) == 24
    assert _first_url("https://a.kr/x, http://b.kr/y") == "https://a.kr/x"
    assert _first_url("https://a.kr/x | https://b.kr/y") == "https://a.kr/x"
    assert _first_url("원문 참조") is None and _first_url(None) is None


def test_api_real_student_returns_markdown():
    res = client.get("/export", params={"student_id": "VS-0001"})
    assert res.status_code == 200
    body = res.json()
    assert body["count"] == len(body["scholarship_ids"]) > 0
    assert body["markdown"].startswith("# 내 맞춤 장학금 후보") and "## 공고별 준비 서류" in body["markdown"]


def test_api_status_codes():
    assert client.get("/export").status_code == 422
    assert client.get("/export", params={"student_id": "VS-9999"}).status_code == 404
    assert client.get("/export", params={"student_id": "VS-0001", "scholarship_ids": "EX-9999-999"}).status_code == 404


def test_api_selected_ids_and_flags():
    one = client.get("/export", params={"student_id": "VS-0001", "scholarship_ids": "EX-2026-025"}).json()
    assert one["scholarship_ids"] == ["EX-2026-025"]
    everything = client.get("/export", params={"student_id": "VS-0003", "include_closed": True,
                                               "include_ineligible": True}).json()
    assert everything["count"] == 31
