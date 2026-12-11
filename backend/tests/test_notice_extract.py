import json

import httpx
import pymupdf
import pytest

from app.main import app
from app.services import notice_extract
from app.services.admin_edits import fields_from_scholarship
from app.services.scholarships import get_base_scholarship
from app.snowchat.gateway import GatewayClient, get_gateway_client
from tests.test_notice_register import auth, client, db, register

EVIDENCE = "GPA of 3.0 or above"


BODY = f"Applicants need a {EVIDENCE} and must be enrolled this semester."


def pdf():
    doc = pymupdf.open()
    doc.new_page().insert_text((50, 80), "Scholarship notice for undergraduate students, please read carefully.")
    doc.new_page().insert_text((50, 80), f"Applicants need a {EVIDENCE} and must be enrolled this semester.")
    return doc.tobytes()


def condition(**over):
    return {"type": "required", "field": "gpa_total", "op": ">=", "value": 3, "unit": "4.5", "judgeable": True,
            "evidence": EVIDENCE, "page": 1, "file": "notice.pdf", **over}


MAIN = {
    "basic": {"name": "새빛장학", "organization": "학생지원팀", "source": "internal", "category": "성적",
              "amount": "100만원", "quota": None, "contact_email": "a@sookmyung.ac.kr"},
    "conditions": [condition(), condition(evidence="없는 문구", value=2.0), condition(field="nonsense", value="추천"), {"type": "required"}],
    "documents": [{"name": "재학증명서", "required": True}],
    "application": {"method": "email", "submit_url": "javascript:alert(1)"},
    "duplicate_policy": {"note": "타 장학금과 중복 불가"}, "notes": ["금액 확인"],
}
DATES = {"dates": [
    {"type": "recruit_start", "date": "2099-12-01", "time": None, "status": "explicit"},
    {"type": "school_deadline", "date": "2099-12-20", "time": "17:00", "status": "explicit"},
    {"type": "foundation_deadline", "date": "2099-02-30", "time": None, "status": "explicit"},
    {"type": "announce", "date": "2099-12-25", "time": None, "status": "explicit"},
]}


def use(handler, key="k"):
    gateway = GatewayClient(key, "m", "https://example.test/v1", transport=httpx.MockTransport(handler))
    app.dependency_overrides[get_gateway_client] = lambda: gateway


def answer(request):
    system = json.loads(request.content)["messages"][0]["content"]
    body = MAIN if '"basic"' in system else DATES
    if "옮겨 적는 도구" in system:
        return httpx.Response(200, json={"choices": [{"message": {"content": BODY}, "finish_reason": "stop"}]})
    text = "```json\n" + json.dumps(body, ensure_ascii=False) + "\n```"
    return httpx.Response(200, json={"choices": [{"message": {"content": text}, "finish_reason": "stop"}]})


def extract(headers, files=None, text=""):
    files = [("notice.pdf", pdf())] if files is None else files
    return client.post("/admin/extract", headers=headers, data={"notice_text": text}, files=[("files", f) for f in files])


def test_extract_fills_fields_and_checks_evidence(auth):
    use(answer)
    res = extract(auth)
    assert res.status_code == 200, res.text
    body = res.json()
    fields = body["fields"]
    assert fields["name"] == "새빛장학" and fields["deadline_school"] == "2099-12-20T17:00"
    assert fields["recruit_start"] == "2099-12-01" and fields["announce_at"] == "2099-12-25"
    assert "deadline_foundation" not in fields and "submit_url" not in fields and "quota" not in fields
    good, missing, unknown = body["conditions"]
    assert (good["check"], good["page"], good["judgeable"], good["value"]) == ("ok", 2, True, 3.0)
    assert missing["check"] == "not_found" and not missing["judgeable"]
    assert (unknown["field"], unknown["op"], unknown["judgeable"]) == ("other", "manual", False)
    assert body["extra_notes"][0]["text"] == "중복 수혜: 타 장학금과 중복 불가"
    assert missing["evidence"] == "" and body["notes"] == []
    assert body["missing"] == {"recruit_start": "시각 미명시"}


def test_extracted_conditions_are_registered(auth):
    use(answer)
    conditions = [{k: v for k, v in c.items() if k != "check"} for c in extract(auth).json()["conditions"]]
    conditions[0]["text"] = "3.5"
    res = register(auth, [("notice.pdf", pdf())], conditions=[*conditions, {"type": "exclude", "text": "휴학생"}])
    assert res.status_code == 201, res.text
    saved = res.json()["scholarship"]["conditions"]
    assert (saved[0]["field"], saved[0]["value"], saved[0]["page"], saved[0]["file"]) == ("gpa_total", 3.5, 2, "notice.pdf")
    assert saved[0]["judgeable"] and saved[0]["evidence"] == EVIDENCE
    assert saved[-1]["op"] == "manual" and not saved[-1]["judgeable"]


def test_condition_drops_file_that_was_not_uploaded(auth):
    res = register(auth, [("other.pdf", pdf())], conditions=[{"text": "3.0", **condition(value=3.0)}])
    saved = res.json()["scholarship"]["conditions"][0]
    assert saved["file"] is None and saved["page"] is None


def test_body_is_filled_only_when_empty(auth):
    use(answer)
    assert extract(auth).json()["fields"]["notice_text"] == BODY
    assert "notice_text" not in extract(auth, text="이미 적은 본문").json()["fields"]


def test_body_failure_falls_back_to_pdf_text(auth):
    def flaky(request):
        if "옮겨 적는 도구" in json.loads(request.content)["messages"][0]["content"]:
            return httpx.Response(500)
        return answer(request)
    use(flaky)
    assert EVIDENCE in extract(auth).json()["fields"]["notice_text"]


@pytest.mark.parametrize("url, expected", [
    ("https://snowe.sookmyung.ac.kr/bbs5//messages/1207926/print", "https://snowe.sookmyung.ac.kr/bbs5/boards/notice/1207926"),
    ("https://a.kr/view?id=1", "https://a.kr/view?id=1"),
    ("https://a.kr/not-in-text", ""),
    ("https://a.kr/cut…", ""),
    (None, ""),
])
def test_source_url_must_be_in_the_notice(url, expected):
    text = "https://snowe.sookmyung.ac.kr/bbs5//messages/1207926/print https://a.kr/view?id=1 https://a.kr/cut…"
    assert notice_extract._source_url(url, [notice_extract.Page(file="a.pdf", page=1, text=text)]) == expected


@pytest.mark.parametrize("body, ok", [
    ("마감 2026. 12. 11. 문의 a@b.kr, 장학금 100만원", True),
    ("마감 2026. 12. 12. 문의 a@b.kr, 장학금 100만원", False),
    ("마감 2026. 12. 11. 문의 a@b.kr, 장학금 100만원 quarter", False),
    ("마감 2026. 12. 11. 문의 a@b.kr", False),
    ("", False),
])
def test_body_matches(body, ok):
    assert notice_extract.body_matches(body, "메뉴\n마감 2026.12.11.\n문의 a@b.kr, 장학금 100만 원") is ok


def test_tidy_drops_only_page_info():
    text = "[공고.pdf p.1] (이미지로 된 쪽)\n단축 url\n사업자번호: 101-82-07976\nⓒ The Foundation.\n조회수: 2205\n등록일 2026-03-18\n첨부파일: 공고.hwp [용량:83.5 KByte]\n등록일로부터 3일 이내\n\n\n\n문의처: 02-901-6292 (mailto:a@b.kr)\n태그 장학금, 재단\n본 저작물은 \"공공누리\" 제4유형입니다."
    assert notice_extract._tidy(text) == "등록일로부터 3일 이내\n\n문의처: 02-901-6292"


def test_wrong_body_is_retried_then_replaced_by_pdf_text(auth):
    calls = []

    def wrong(request):
        if "옮겨 적는 도구" in json.loads(request.content)["messages"][0]["content"]:
            calls.append(1)
            return httpx.Response(200, json={"choices": [{"message": {"content": "GPA 2.5"}}]})
        return answer(request)
    use(wrong)
    assert EVIDENCE in extract(auth).json()["fields"]["notice_text"] and len(calls) == 2


def stream(headers):
    res = client.post("/admin/extract/stream", headers=headers, files=[("files", ("notice.pdf", pdf()))])
    return res.status_code, [json.loads(line) for line in res.text.splitlines()] if res.status_code == 200 else []


def test_stream_reports_steps_then_result(auth):
    use(answer)
    status, events = stream(auth)
    assert status == 200 and {e["step"] for e in events[:-1]} == {"read", "conditions", "dates", "body"}
    assert events[0] == {"step": "read"} and events[-1]["result"]["fields"]["name"] == "새빛장학"


def test_stream_reports_error_and_needs_login(auth):
    use(lambda request: httpx.Response(402))
    assert stream(auth)[1][-1] == {"error": "SNOWCHAT 크레딧이 부족해요"}
    assert stream({})[0] == 401


def test_bare_domain_becomes_link(auth, monkeypatch):
    use(answer)
    monkeypatch.setitem(MAIN["application"], "submit_url", "apply.kfas.or.kr")
    assert extract(auth).json()["fields"]["submit_url"] == "https://apply.kfas.or.kr"


def test_ambiguous_dates_stay_blank():
    fields, _, missing = notice_extract._dates([{"type": "foundation_deadline", "date": "2099-12-20", "time": "17:00", "status": "ambiguous"}])
    assert fields == {} and missing == {"deadline_foundation": "날짜 불명확"}


def test_date_without_time_registers_as_date_only(auth):
    res = register(auth, deadline_school="2099-12-20", recruit_start="2099-12-01")
    assert res.status_code == 201, res.text
    sid = res.json()["scholarship"]["id"]
    assert client.get("/dday", params={"scholarship_id": sid}).json()["school"]["deadline"] == "2099-12-20"
    fields = fields_from_scholarship(get_base_scholarship(sid)).model_dump()
    assert (fields["deadline_school"], fields["recruit_start"]) == ("2099-12-20", "2099-12-01")
    assert client.put(f"/admin/scholarships/{sid}/draft", json=fields, headers=auth).json()["changed"] is False


def test_notice_without_deadline_or_organization_registers(auth):
    res = register(auth, deadline_school="", organization="")
    assert res.status_code == 201, res.text
    sid = res.json()["scholarship"]["id"]
    assert client.get("/dday", params={"scholarship_id": sid}).json()["school"] is None


def test_bad_number_is_rejected(auth):
    assert register(auth, conditions=[{"text": "높음", **condition(value=3.0)}]).status_code == 422


@pytest.mark.parametrize("field, op, value, unit, ok", [
    ("gpa_total", ">=", 3.0, None, True),
    ("gpa_total", ">=", 80.0, "100점 만점", False),
    ("gpa_total", ">=", 3.3, "4.3 만점", False),
    ("gpa_total_43", ">=", 3.3, "4.3 만점", True),
    ("gpa_total_43", ">=", 3.5, "4.5 만점", False),
    ("gpa_prev_43", ">=", 4.4, None, False),
    ("current_year", ">=", "2학년", None, False),
    ("current_year", "in", [2, 3], None, True),
    ("degree", "in", "학부", None, False),
    ("special_status", "in", ["없는값"], None, False),
    ("employed", "bool", True, None, True),
    ("other", "==", "x", None, False),
])
def test_usable(field, op, value, unit, ok):
    assert notice_extract.is_usable(field, op, value, unit) is ok


@pytest.mark.parametrize("status, expected", [(402, 503), (429, 429), (500, 502), (502, 502)])
def test_upstream_errors(auth, status, expected):
    use(lambda request: httpx.Response(status))
    assert extract(auth).status_code == expected


def test_bad_json_and_missing_key(auth):
    use(lambda request: httpx.Response(200, json={"choices": [{"message": {"content": "죄송해요"}}]}))
    assert extract(auth).status_code == 502
    use(answer, key=None)
    assert extract(auth).status_code == 503


def test_unreadable_input_and_login(auth):
    use(answer)
    assert extract({}).status_code == 401
    assert extract(auth, files=[]).status_code == 422
    assert extract(auth, files=[("a.pdf", b"%PDF-1.4 broken")]).status_code == 422
    assert extract(auth, files=[], text="학부 재학생 모집 공고").status_code == 200
