import io
import json
import zipfile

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


def hwpx():
    section = """<?xml version="1.0" encoding="UTF-8"?>
    <hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
      <hp:p><hp:run><hp:t>장학 공고</hp:t></hp:run></hp:p>
      <hp:p><hp:run><hp:t>학부 재학생</hp:t></hp:run></hp:p>
      <hp:p><hp:run><hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>지원 금액</hp:t></hp:run></hp:p></hp:subList></hp:tc><hp:tc><hp:subList><hp:p><hp:run><hp:t>100만원</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl></hp:run></hp:p>
    </hs:sec>"""
    image = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f0001040100b51c0c020000000049454e44ae426082")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("mimetype", "application/hwp+zip", compress_type=zipfile.ZIP_STORED)
        archive.writestr("Contents/section0.xml", section)
        archive.writestr("BinData/BIN0001.png", image)
    return stream.getvalue()


def condition(**over):
    return {"type": "required", "field": "gpa_total", "op": ">=", "value": 3, "unit": "4.5", "judgeable": True,
            "evidence": EVIDENCE, "page": 1, "file": "notice.pdf", **over}


MAIN = {
    "basic": {"name": "새빛장학", "organization": "학생지원팀", "source": "internal", "category": "성적",
              "amount": "100만원", "quota": None, "contact_email": "a@sookmyung.ac.kr"},
    "conditions": [condition(), condition(evidence="없는 문구", value=2.0), condition(field="nonsense", value="추천"), {"type": "required"}],
    "documents": [{"name": "재학증명서", "required": True}],
    "application": {"method": "email", "submit_url": "javascript:alert(1)", "recommendation": {"required": True, "from": "지도교수"}},
    "duplicate_policy": {"note": "타 장학금과 중복 불가"}, "notes": ["금액 확인"],
}
POST_AWARD = {
    "post_award": [
        {"kind": "grade", "title": "평점 3.0 이상을 유지해야 해요", "detail": None, "evidence": EVIDENCE, "page": 1, "file": "notice.pdf"},
        {"kind": "leave", "title": "휴학할 수 없어요", "evidence": "없는 문구"},
        {"kind": "nonsense", "title": "학기 중에 재학해야 해요", "evidence": "must be enrolled this semester"},
        {"kind": "activity", "title": "조건과 같은 내용", "evidence": EVIDENCE, "same_as": 1},
        {"kind": "report", "title": "", "evidence": EVIDENCE}, "잘못된 값",
    ],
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
    body = MAIN if '"basic"' in system else POST_AWARD if "지켜야 하는 약속" in system else DATES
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
    assert (fields["recommendation"], fields["recommendation_from"]) == ("yes", "지도교수")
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


def test_post_award_is_filled_from_the_notice(auth):
    use(answer)
    body = extract(auth).json()
    assert [(i["kind"], i["evidence"], i["file"], i["page"]) for i in body["post_award"]] == [
        ("grade", EVIDENCE, "notice.pdf", 2), ("activity", "must be enrolled this semester", "notice.pdf", 2)]
    saved = register(auth, [("notice.pdf", pdf())], post_award=body["post_award"]).json()["scholarship"]["post_award"]
    assert [(i["title"], i["file"], i["page"]) for i in saved] == [
        ("평점 3.0 이상을 유지해야 해요", "notice.pdf", 2), ("학기 중에 재학해야 해요", "notice.pdf", 2)]
    other = register(auth, [("other.pdf", pdf())], post_award=body["post_award"]).json()["scholarship"]["post_award"]
    assert other[0]["evidence"] == EVIDENCE and other[0]["file"] is None and other[0]["page"] is None


def test_post_award_request_lists_the_conditions(auth):
    seen = []
    def spy(request):
        messages = json.loads(request.content)["messages"]
        if "지켜야 하는 약속" in messages[0]["content"]:
            seen.append(messages[1]["content"][0]["text"])
        return answer(request)
    use(spy)
    extract(auth)
    assert len(seen) == 1 and f"[자격 조건]\n1. {EVIDENCE}" in seen[0]


def test_post_award_failure_keeps_the_rest(auth):
    def flaky(request):
        if "지켜야 하는 약속" in json.loads(request.content)["messages"][0]["content"]:
            return httpx.Response(200, json={"choices": [{"message": {"content": ""}, "finish_reason": "length"}]})
        return answer(request)
    use(flaky)
    body = extract(auth).json()
    assert body["fields"]["name"] == "새빛장학" and body["conditions"] and body["post_award"] == []
    assert body["notes"] == []


PREP = {
    "purpose": "전공 역량 강화", "evaluation_points": ["전공 이해도", "전공 이해도", ""],
    "evaluation": [{"item": "성적", "weight": 50}, {"item": "학업계획", "weight": 0.3}, {"item": "면접", "weight": None}, {"weight": 1}],
    "essays": [{"title": None, "prompt": "전공을 선택한 이유를 기술하시오.", "summary": "전공 선택 이유", "limit": "A4 1매"}, {"prompt": ""}],
    "writing_rules": ["A4용지 1매 이내"], "ai_policy": "문장 교정에 한하여 활용 가능", "posted_at": "2099-11-25",
}


def with_prep(prep):
    def handler(request):
        if "지원서 준비에 필요한 안내" in json.loads(request.content)["messages"][0]["content"]:
            if prep is None:
                return httpx.Response(200, json={"choices": [{"message": {"content": ""}, "finish_reason": "length"}]})
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(prep, ensure_ascii=False)}, "finish_reason": "stop"}]})
        return answer(request)
    return handler


def test_prep_and_posted_date_are_filled_and_registered(auth):
    use(with_prep(PREP))
    body = extract(auth).json()
    prep = body["prep"]
    assert body["fields"]["posted_at"] == "2099-11-25"
    assert prep["purpose"] == "전공 역량 강화" and prep["evaluation_points"] == ["전공 이해도"]
    assert [(e["item"], e["weight"]) for e in prep["evaluation"]] == [("성적", 0.5), ("학업계획", 0.3), ("면접", None)]
    assert [(e["prompt"], e["summary"], e["limit"]) for e in prep["essays"]] == [("전공을 선택한 이유를 기술하시오.", "전공 선택 이유", "A4 1매")]
    assert prep["writing_rules"] == ["A4용지 1매 이내"] and prep["ai_policy"] == "문장 교정에 한하여 활용 가능"
    saved = register(auth, [("notice.pdf", pdf())], prep=prep).json()["scholarship"]
    assert saved["application"]["essays"][0]["prompt"] == "전공을 선택한 이유를 기술하시오."
    assert saved["application"]["ai_policy"] == "문장 교정에 한하여 활용 가능"


@pytest.mark.parametrize("interview, shown", [
    ({"required": None, "note": "원문에 면접 언급 없음"}, []),
    ({"required": False, "note": "면접 없음"}, []),
    ({"required": True, "note": "12월 10일 대면 면접"}, ["면접: 12월 10일 대면 면접"]),
])
def test_interview_note_only_when_interview_is_required(interview, shown):
    out = {"application": {"interview": interview}}
    assert [n.text for n in notice_extract._extra_notes(out)] == shown


@pytest.mark.parametrize("prep", [None, {"posted_at": "2099-02-30", "essays": [], "evaluation": "잘못된 값"}])
def test_prep_failure_or_empty_answer_keeps_the_rest(auth, prep):
    use(with_prep(prep))
    body = extract(auth).json()
    assert body["fields"]["name"] == "새빛장학" and body["conditions"]
    assert body["prep"] is None and "posted_at" not in body["fields"]


@pytest.mark.parametrize("text, expected", [("3.0", 3.0), ("3.5", 3.5)])
def test_whole_number_gpa_sent_by_the_browser_is_registered(auth, text, expected):
    res = register(auth, [("notice.pdf", pdf())], conditions=[{**condition(value=3), "text": text}])
    assert res.status_code == 201, res.text
    assert res.json()["scholarship"]["conditions"][0]["value"] == expected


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


def test_body_with_a_few_wrong_numbers_keeps_the_other_lines():
    source = "장학 공고\n마감 2026.12.11.\n문의 a@b.kr\n장학금 100만 원"
    written = "장학 공고\n\n마감 2026. 12. 11.\n선발 30명\n문의 a@b.kr\n장학금 100만원"
    assert notice_extract._drop_unmatched(written, source, False) == "장학 공고\n\n마감 2026. 12. 11.\n문의 a@b.kr\n장학금 100만원"
    many = written + "\n선발 31명\n선발 32명\n선발 33명"
    assert notice_extract._drop_unmatched(many, source, False) == ""


def test_wrapped_pdf_lines_are_joined():
    text = "신청일 현재 군 관내에 주소를 두고 2년 이상 계속하여 거주하고 있는 자로, 부모\n또는 보호자가 거주하여야 한다.\n1. 첫째 항목\n- 세부 항목"
    assert notice_extract._join_wrapped(text) == "신청일 현재 군 관내에 주소를 두고 2년 이상 계속하여 거주하고 있는 자로, 부모 또는 보호자가 거주하여야 한다.\n1. 첫째 항목\n- 세부 항목"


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
    assert status == 200 and {e["step"] for e in events[:-1]} == {"read", "conditions", "dates", "body", "post_award"}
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


def test_hwpx_text_table_and_image_are_read_without_saved_intermediate_files():
    pages, notes = notice_extract.read_pages([("공고.hwpx", hwpx())], "")
    assert notes == []
    assert len(pages) == 1 and pages[0].file == "공고.hwpx" and pages[0].page == 1
    assert pages[0].text.splitlines() == ["장학 공고", "학부 재학생", "지원 금액", "100만원"]
    assert pages[0].image and pages[0].image.startswith("data:image/png;base64,")


def test_hwpx_can_be_used_by_admin_autofill(auth):
    use(answer)
    res = extract(auth, files=[("공고.hwpx", hwpx())])
    assert res.status_code == 200, res.text
    assert res.json()["fields"]["name"] == "새빛장학"


def test_hwpx_evidence_keeps_file_without_invented_page():
    pages, _ = notice_extract.read_pages([("공고.hwpx", hwpx())], "")
    assert "[공고.hwpx]" in notice_extract._content("", pages)[1]["text"]
    assert "p.1" not in notice_extract._content("", pages)[1]["text"]
    item = notice_extract.clean_condition(condition(field="other", op="manual", value="재학생", evidence="학부 재학생", file="공고.hwpx"), pages)
    awards, _ = notice_extract.clean_post_award_items([
        {"kind": "report", "title": "서류를 내야 해요", "evidence": "지원 금액", "file": "공고.hwpx", "page": 1}
    ], pages)
    assert item and item.check == "ok" and item.file == "공고.hwpx" and item.page is None
    assert len(awards) == 1 and awards[0].file == "공고.hwpx" and awards[0].page is None


def test_broken_hwpx_has_a_clear_error():
    with pytest.raises(notice_extract.FileError, match="올바른 HWPX"):
        notice_extract.read_pages([("공고.hwpx", b"not a zip")], "")


def test_saved_external_notice_can_be_read_again(auth):
    sid = "EX-2026-025"
    client.post(f"/admin/scholarships/{sid}/files", headers=auth, files=[("files", ("extra.pdf", pdf()))])
    sent = []

    def spy(request):
        sent.append(request.content)
        return answer(request)
    use(spy)
    res = client.post(f"/admin/scholarships/{sid}/extract/stream", headers=auth)
    events = [json.loads(line) for line in res.text.splitlines()]
    assert res.status_code == 200 and events[-1]["result"]["fields"]["deadline_school"] == "2099-12-20T17:00"
    assert sent and any(EVIDENCE.encode() in body for body in sent)


def test_internal_notice_can_be_read_again(auth):
    use(answer)
    client.post("/admin/scholarships/IN-2026-004/files", headers=auth, files=[("files", ("notice.pdf", pdf()))])
    res = client.post("/admin/scholarships/IN-2026-004/extract/stream", headers=auth)
    assert res.status_code == 200 and json.loads(res.text.splitlines()[-1])["result"]["fields"]["deadline_school"] == "2099-12-20T17:00"


def several_programs(programs, found_by_main=()):
    seen = []

    def handler(request):
        content = json.loads(request.content)["messages"]
        seen.append(json.dumps(content, ensure_ascii=False))
        system = content[0]["content"]
        if "몇 개 들어 있는지" in system:
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({"programs": list(programs)}, ensure_ascii=False)}, "finish_reason": "stop"}]})
        if '"basic"' in system:
            body = {**MAIN, "basic": {**MAIN["basic"], "programs": list(found_by_main)}}
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body, ensure_ascii=False)}, "finish_reason": "stop"}]})
        return answer(request)

    use(handler)
    return seen


def test_notice_with_several_programs_asks_which_one_first(auth):
    seen = several_programs(["가 장학", "나 장학", "가 장학"])
    body = extract(auth).json()
    assert body["programs"] == ["가 장학", "나 장학"] and body["fields"] == {} and body["conditions"] == []
    seen.clear()
    res = client.post("/admin/extract", headers=auth, data={"notice_text": "", "target": "나 장학"}, files=[("files", ("notice.pdf", pdf()))])
    picked = res.json()
    assert picked["programs"] == [] and picked["fields"]["name"] == "학생지원팀 나 장학" and picked["conditions"]
    assert not any("몇 개 들어 있는지" in s for s in seen)
    assert sum("대상 장학금" in s and "나 장학" in s for s in seen) >= 3


def test_programs_found_only_by_the_full_read_are_still_offered(auth):
    several_programs([], found_by_main=["가 장학", "나 장학"])
    body = extract(auth).json()
    assert body["programs"] == ["가 장학", "나 장학"] and body["fields"]["name"] == "새빛장학"


def test_either_or_conditions_are_not_all_judged():
    page = [notice_extract.Page(file="notice.pdf", page=1, text="평점 3.5이상/4.5만점 (3.3이상/4.3만점) 차상위계층 혹은 1~3구간")]
    raw = [
        condition(field="gpa_prev", value=3.5, evidence="3.5이상/4.5만점"),
        condition(field="gpa_prev_43", value=3.3, unit="4.3 만점", evidence="(3.3이상/4.3만점)"),
        condition(field="special_status", op="in", value=["차상위"], unit=None, evidence="차상위계층 혹은 1~3구간"),
        condition(field="income_bracket", op="<=", value=3, unit=None, evidence="차상위계층 혹은 1~3구간"),
    ]
    found = notice_extract.mark_alternatives([notice_extract.clean_condition(r, page) for r in raw])
    assert [c.judgeable for c in found] == [False, True, True, False]
    assert found[0].exception and found[3].exception


@pytest.mark.parametrize("url, school", [
    ("https://hyds.hanyang.ac.kr/front/notice/1", "hanyang.ac.kr"),
    ("http://snowe.sookmyung.ac.kr/bbs5/boards/notice/1", ""),
    ("https://www.stxfoundation.or.kr/", ""),
    ("", ""),
])
def test_other_school(url, school):
    assert notice_extract.other_school(url) == school


def test_other_school_notice_drops_its_own_deadline_and_contact(auth):
    url = "https://hyds.hanyang.ac.kr/front/notice/1"

    def other(request):
        system = json.loads(request.content)["messages"][0]["content"]
        if '"basic"' in system:
            body = {**MAIN, "basic": {**MAIN["basic"], "source_url": url, "contact_email": "who@hanyang.ac.kr"}}
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body, ensure_ascii=False)}, "finish_reason": "stop"}]})
        if "옮겨 적는 도구" in system:
            text = f"Apply to who@hanyang.ac.kr\nApplicants need a {EVIDENCE}"
            return httpx.Response(200, json={"choices": [{"message": {"content": text}, "finish_reason": "stop"}]})
        return answer(request)

    use(other)
    doc = pymupdf.open()
    doc.new_page().insert_text((50, 80), f"{url} Apply to who@hanyang.ac.kr")
    doc.new_page().insert_text((50, 80), f"Applicants need a {EVIDENCE} and must be enrolled this semester.")
    body = extract(auth, files=[("notice.pdf", doc.tobytes())]).json()
    assert body["fields"]["source_url"] == url
    assert "deadline_school" not in body["fields"] and "contact_email" not in body["fields"]
    assert not any("hanyang.ac.kr" in n for n in body["notes"])
    assert "hanyang" not in body["fields"]["notice_text"] and EVIDENCE in body["fields"]["notice_text"]


@pytest.mark.parametrize("target, name", [("SOS 장학금", "학생지원팀 SOS 장학금"), ("학생지원팀 대학생", "학생지원팀 대학생"), ("새빛", "새빛장학")])
def test_picked_program_names_the_notice(auth, target, name):
    several_programs([])
    res = client.post("/admin/extract", headers=auth, data={"notice_text": "", "target": target}, files=[("files", ("notice.pdf", pdf()))])
    assert res.json()["fields"]["name"] == name


def test_main_reply_without_basic_is_asked_again(auth):
    calls = []

    def forgetful(request):
        if '"basic"' in json.loads(request.content)["messages"][0]["content"]:
            calls.append(1)
            body = MAIN if len(calls) > 1 else {k: v for k, v in MAIN.items() if k != "basic"}
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body, ensure_ascii=False)}, "finish_reason": "stop"}]})
        return answer(request)

    use(forgetful)
    res = client.post("/admin/extract", headers=auth, data={"notice_text": ""}, files=[("files", ("notice.pdf", pdf()))])
    assert len(calls) == 2
    assert res.json()["fields"]["name"] == MAIN["basic"]["name"]


def test_main_reply_with_only_basic_is_asked_again(auth):
    calls = []

    def forgetful(request):
        if '"basic"' in json.loads(request.content)["messages"][0]["content"]:
            calls.append(1)
            body = MAIN if len(calls) > 1 else {"basic": MAIN["basic"]}
            return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body, ensure_ascii=False)}, "finish_reason": "stop"}]})
        return answer(request)

    use(forgetful)
    res = client.post("/admin/extract", headers=auth, data={"notice_text": ""}, files=[("files", ("notice.pdf", pdf()))])
    assert len(calls) == 2
    assert res.json()["conditions"]

def test_tidy_drops_unreadable_and_empty_marks():
    text = "1. 지원 대상\n비고: [확인 불가]\n[확인 불가] (우상단 장식 숫자)\n확인 내용: (없음)\n금액: 100만원 [확인 불가]\n추천인원: 제한없음"
    assert notice_extract._tidy(text) == "1. 지원 대상\n금액: 100만원\n추천인원: 제한없음"


def test_body_for_picked_program_may_leave_other_amounts_out():
    source = "SOS 장학금 100만원\n특기생 200만원"
    assert notice_extract.body_matches("SOS 장학금 100만원", source, partial=True)
    assert not notice_extract.body_matches("SOS 장학금 100만원", source)


def test_post_award_marked_same_as_a_different_condition_is_kept():
    assert notice_extract._same_text("명칭 불구 한국장학재단 등에서 학자금을 전액 지원 받은 경우", "한국장학재단 등에서 학자금을 전액 지원 받은 경우")
    assert not notice_extract._same_text("장학생 최종 선발 이후 1년 이내에 휴학이 확인되는 경우 장학금 지원 중단", "선발 후 2027년 1학기, 2학기 모두 재학이 가능한 자")
    assert not notice_extract._same_text("지원금을 받는 시점까지 학생의 부모 또는 보호자의 주소를 유지해야 합니다.", "보호자가 공고일 현재 3년 이상 계속하여 영광군에 주민등록을 두고 있어야 함")


def test_cut_off_main_answer_is_asked_again_with_more_tokens(auth):
    seen = []

    def handler(request):
        sent = json.loads(request.content)
        if '"basic"' not in sent["messages"][0]["content"]:
            return answer(request)
        seen.append(sent["max_tokens"])
        if len(seen) == 1:
            return httpx.Response(200, json={"choices": [{"message": {"content": "{"}, "finish_reason": "length"}]})
        return answer(request)

    use(handler)
    res = extract(auth)
    assert res.status_code == 200 and seen == [16000, 32000]
    assert res.json()["fields"]["name"] == "새빛장학"


def test_main_answer_without_conditions_or_documents_is_asked_again(auth):
    calls = []

    def handler(request):
        if '"basic"' in json.loads(request.content)["messages"][0]["content"]:
            calls.append(1)
            if len(calls) == 1:
                short = {"basic": {**MAIN["basic"], "programs": ["가", "나"]}, "conditions": [], "documents": []}
                return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(short, ensure_ascii=False)}, "finish_reason": "stop"}]})
        return answer(request)

    use(handler)
    res = extract(auth)
    assert res.status_code == 200 and len(calls) == 2
    assert res.json()["documents"]
