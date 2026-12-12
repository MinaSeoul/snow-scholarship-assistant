import json
import unicodedata
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from app.db import session
from app.db.seed import seed_from_files
from app.main import app
from app.routers import chat as chat_router
from app.routers import feedback as feedback_router
from app.services import mock_portal, notice_files, scholarships
from app.services.admin_edits import fields_from_scholarship
from app.services.notifications import _show
from app.snowchat.client import ChatCompletion, SnowchatSettings, get_snowchat_client
from app.snowchat.messages import extra_notes_block, with_extra_notes

client = TestClient(app)
SID = "EX-2026-025"
STUDENT = mock_portal.list_students_from_files()[0].student_id
BASE = {s.id: s for s in scholarships.load_scholarships_from_files().items}
PDF = b"%PDF-1.4 test"


@pytest.fixture(autouse=True)
def db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'ssa.db'}")
    monkeypatch.setenv("ADMIN_PASSWORD", "pw")
    for name in ("ADMIN_ID", "ADMIN_SECRET"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(notice_files, "ORIGINALS_DIR", tmp_path / "none")
    session._engine_for.cache_clear()
    session.mark_ready(False)
    seed_from_files()
    yield
    app.dependency_overrides.clear()
    session.mark_ready(False)
    session._engine_for.cache_clear()


@pytest.fixture
def auth():
    token = client.post("/admin/login", json={"admin_id": "AD-0001", "password": "pw"}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def notice(**changes) -> dict:
    return {
        "source": "internal", "category": "생활", "name": "눈송이 생활비 장학", "organization": "학생지원팀",
        "deadline_school": "2099-12-20T17:00", "notice_text": "학부 재학생에게 생활비를 지원합니다.", **changes,
    }


def register(auth, files=(), **changes):
    return client.post(
        "/admin/scholarships", headers=auth, data={"payload": json.dumps(notice(**changes))},
        files=[("files", f) for f in files] or None,
    )


def list_ids() -> list[str]:
    return [i["scholarship_id"] for i in client.get("/list", params={"student_id": STUDENT}).json()["items"]]


class FakeChat:
    def chat(self, bot_id, messages):
        self.content = messages[0]["content"]
        return ChatCompletion(content="답", credits=1.0, elapsed_ms=1, http_status=200)


def counsel_context(scholarship_id: str) -> str:
    fake = FakeChat()
    app.dependency_overrides[get_snowchat_client] = lambda: fake
    client.post("/chat/counsel", json={"student_id": STUDENT, "scholarship_id": scholarship_id, "question": "메일은?"})
    return fake.content


def overview_context() -> str:
    fake = FakeChat()
    app.dependency_overrides[get_snowchat_client] = lambda: fake
    client.post("/chat/overview", json={"student_id": STUDENT, "question": "뭐부터 해요?"})
    return fake.content


def test_registered_notice_reaches_every_student_api(auth, monkeypatch):
    monkeypatch.setattr(chat_router, "get_settings", lambda: SnowchatSettings(snowchat_list_chatbot_id="1"))
    res = register(
        auth, [("공고.pdf", PDF)], contact_email="a@sookmyung.ac.kr",
        conditions=[{"type": "required", "text": "학부 재학생"}], documents=[{"name": "재학증명서 1부"}],
        extra_notes=[{"kind": "제출 서류", "text": "통장 사본 추가"}],
    )
    assert res.status_code == 201, res.text
    body = res.json()
    sid = body["scholarship"]["id"]
    assert sid.startswith("IN-") and sid.endswith("-901") and body["manual"]
    assert body["record"]["state"] == "approved" and body["record"]["history"][0]["action"] == "register"

    assert sid in list_ids()
    detail = client.get(f"/scholarships/{sid}").json()
    assert detail["notice_text"].startswith("학부 재학생") and detail["contact_email"] == "a@sookmyung.ac.kr"
    assert detail["last_verified_at"]
    assert client.get("/dday", params={"scholarship_id": sid}).json()["school"]["deadline"].startswith("2099-12-20")
    doc = client.get("/documents", params={"scholarship_id": sid}).json()["documents"][0]
    assert doc["issuer"]["id"] == "school-cert"
    file = client.get(f"/scholarships/{sid}/files/{quote('공고.pdf')}")
    assert file.content == PDF and file.headers["content-type"] == "application/pdf"
    assert file.headers["content-disposition"].startswith("inline")
    context = counsel_context(sid)
    for text in ("[공고 본문]\n학부 재학생", "[제출·문의처] 제출·문의 메일 있음", "- [제출 서류] 통장 사본 추가"):
        assert text in context
    assert f"| {sid} | [제출 서류] 통장 사본 추가" in overview_context()


def test_notice_without_conditions_is_never_shown_as_eligible(auth):
    sid = register(auth).json()["scholarship"]["id"]
    assert client.get("/judge", params={"student_id": STUDENT, "scholarship_id": sid}).json()["status"] != "eligible"


def test_unpublished_notice_is_hidden_until_approved(auth):
    sid = register(auth, [("공고.pdf", PDF)], publish=False).json()["scholarship"]["id"]
    file = f"/scholarships/{sid}/files/{quote('공고.pdf')}"
    assert sid not in list_ids()
    assert client.get(f"/scholarships/{sid}").status_code == client.get(file).status_code == 404
    assert client.get(f"/admin{file}", headers=auth).content == PDF
    assert client.get(f"/admin{file}").status_code == 401
    client.post(f"/admin/scholarships/{sid}/approve", json={}, headers=auth)
    assert sid in list_ids() and client.get(file).status_code == 200


def test_registered_notice_survives_reseed_and_can_be_edited(auth):
    sid = register(auth).json()["scholarship"]["id"]
    seed_from_files()
    assert sid in list_ids()
    base = client.get(f"/admin/scholarships/{sid}", headers=auth).json()["scholarship"]
    fields = fields_from_scholarship(scholarships.get_base_scholarship(sid)).model_dump()
    fields |= {"notice_text": "고친 본문", "deadline_school": "2099-12-31T17:00"}
    assert base["notice_text"] != "고친 본문"
    client.put(f"/admin/scholarships/{sid}/draft", json=fields, headers=auth)
    client.post(f"/admin/scholarships/{sid}/approve", json={}, headers=auth)
    assert client.get(f"/scholarships/{sid}").json()["notice_text"] == "고친 본문"


def test_ids_count_up_by_source(auth):
    ids = [register(auth, source=s).json()["scholarship"]["id"] for s in ("internal", "internal", "external")]
    assert [i[:2] + i[-3:] for i in ids] == ["IN901", "IN902", "EX901"]


@pytest.mark.parametrize("changes, word", [
    ({"name": " "}, "공고명"),
    ({"notice_text": ""}, "본문"), ({"contact_email": "a@b"}, "이메일"), ({"source_url": "javascript:alert(1)"}, "http"),
    ({"recruit_start": "2100-01-01T00:00"}, "모집 시작"), ({"category": "없는 유형"}, "category"),
])
def test_invalid_notice_is_rejected_and_nothing_is_saved(auth, changes, word):
    res = register(auth, **changes)
    assert res.status_code == 422 and word in res.json()["detail"]
    assert len(list_ids()) == len(BASE)


def test_bad_file_rejects_the_whole_notice(auth):
    res = register(auth, [("공고.pdf", PDF), ("x.html", b"<script>")])
    assert res.status_code == 422 and len(list_ids()) == len(BASE)


def test_register_needs_admin():
    assert register({}).status_code == 401


def upload(auth, *files, sid=SID):
    return client.post(f"/admin/scholarships/{sid}/files", headers=auth, files=[("files", f) for f in files])


def test_uploading_the_original_makes_the_attachment_open(auth):
    name = f"{SID}_notice.pdf"
    url = f"/scholarships/{SID}/files/{name}"
    before = client.get(url, follow_redirects=False)
    assert before.status_code == 404 and "location" not in before.headers
    body = upload(auth, (name, PDF)).json()
    item = next(a for a in body["attachments"] if a["name"] == name)
    assert item["available"] and item["label"] == "공고문" and item["file_id"]
    assert client.get(url).content == PDF
    client.delete(f"/admin/scholarships/{SID}/files/{item['file_id']}", headers=auth)
    assert client.get(url).status_code == 404


def test_mac_filename_duplicates_and_non_inline_files(auth):
    upload(auth, (unicodedata.normalize("NFD", "신청서.hwp"), b"x"), ("신청서.hwp", b"y"))
    names = [a["name"] for a in client.get(f"/scholarships/{SID}").json()["attachments"] if a["file_id"]]
    assert names == ["신청서.hwp", "신청서 (2).hwp"]
    res = client.get(f"/scholarships/{SID}/files/{quote(unicodedata.normalize('NFD', '신청서.hwp'))}")
    assert res.content == b"x" and res.headers["content-disposition"].startswith("attachment")


@pytest.mark.parametrize("name, data", [("a.svg", b"<svg>"), ("a.pdf", b"<html>"), ("a.pdf", b""), ("a.exe", b"MZ")])
def test_unsafe_or_broken_files_are_rejected(auth, name, data):
    assert upload(auth, (name, data)).status_code == 422


def test_file_limits(auth, monkeypatch):
    monkeypatch.setattr(notice_files, "MAX_FILE_BYTES", 5)
    assert upload(auth, ("a.zip", b"123456")).status_code == 422
    assert upload(auth, *[(f"{i}.zip", b"1") for i in range(11)]).status_code == 422


def test_file_id_of_another_notice_is_not_deleted(auth):
    file_id = upload(auth, ("a.zip", b"1")).json()["attachments"][-1]["file_id"]
    client.delete(f"/admin/scholarships/IN-2026-004/files/{file_id}", headers=auth)
    assert client.get(f"/scholarships/{SID}/files/a.zip").status_code == 200


def edit(auth, **changes):
    fields = {**fields_from_scholarship(BASE[SID]).model_dump(), **changes}
    return client.put(f"/admin/scholarships/{SID}/draft", json=fields, headers=auth)


def test_extra_notes_reach_student_and_ai_only_after_approval(auth):
    body = edit(auth, extra_notes=[{"kind": "일정 변경", "text": " 마감이\n연장됐어요 "}, {"kind": "기타", "text": " "}],
                contact_email="new@sookmyung.ac.kr", contact_phone="").json()
    assert body["changed"]
    assert client.get(f"/scholarships/{SID}").json()["extra_notes"] == []
    assert "[기타 확인 사항]" not in counsel_context(SID)
    record = client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth).json()["record"]
    assert "extra_notes" in [c["key"] for c in record["history"][0]["changes"]]
    detail = client.get(f"/scholarships/{SID}").json()
    assert [n["kind"] for n in detail["extra_notes"]] == ["일정 변경"] and detail["contact_email"] == "new@sookmyung.ac.kr"
    context = counsel_context(SID)
    assert "[기타 확인 사항]\n- [일정 변경] 마감이 연장됐어요" in context and "new@sookmyung.ac.kr" not in context
    assert "[제출·문의처] 제출·문의 메일 있음" in context


def test_extra_notes_reach_the_essay_coach(auth, monkeypatch):
    edit(auth, extra_notes=[{"kind": "기타", "text": "분량은 800자"}])
    client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth)
    fake = FakeChat()
    app.dependency_overrides[get_snowchat_client] = lambda: fake
    monkeypatch.setattr(feedback_router, "get_settings", lambda: SnowchatSettings(snowchat_coach_chatbot_id="1"))
    client.post("/feedback/coach", json={"scholarship_id": SID, "message": "도와줘", "scope": "all"})
    assert "[기타 확인 사항]\n- [기타] 분량은 800자" in fake.content


def test_context_is_unchanged_without_extra_notes():
    assert with_extra_notes("X", BASE[SID]) == "X"
    assert extra_notes_block(BASE[SID]) == "[기타 확인 사항] 없음"


def test_bad_email_is_rejected_when_saving(auth):
    assert edit(auth, contact_email="scholarship@sookmyung").status_code == 422


def test_notification_text_keeps_the_letter_t_and_shortens_long_values():
    assert _show("TOEIC 제출\nKT 장학") == "TOEIC 제출 / KT 장학"
    assert _show("2026-12-20T17:00") == "2026-12-20 17:00"
    assert len(_show("가" * 500)) == 80


def test_contacts_list_used_emails(auth):
    register(auth, contact_email="used@sookmyung.ac.kr")
    items = client.get("/admin/contacts", headers=auth).json()["items"]
    assert [c["email"] for c in items].count("used@sookmyung.ac.kr") == 1
    assert client.get("/admin/contacts").status_code == 401


def test_text_and_presentation_files_can_be_attached():
    """관리자가 받은 그대로 올리는 파일: 텍스트·CSV·파워포인트도 올릴 수 있다."""
    names = ["안내.txt", "메모.md", "명단.csv", "설명.ppt", "설명.pptx"]
    ok = notice_files.validate([(n, b"x") for n in names], set())
    assert [n for n, _ in ok] == names
    with pytest.raises(notice_files.FileError):
        notice_files.validate([("실행.exe", b"x")], set())


def test_only_plain_text_among_the_new_types_opens_in_the_browser():
    assert notice_files.opens_inline("안내.txt") and notice_files.media_type("안내.txt") == "text/plain; charset=utf-8"
    for name in ("메모.md", "명단.csv", "설명.ppt", "설명.pptx"):
        assert not notice_files.opens_inline(name)
    assert notice_files.media_type("명단.csv").startswith("text/csv")


def test_post_award_can_be_edited_and_stays_out_of_the_chatbot(auth):
    item = {"kind": "leave", "title": " 선발 후 1년 안에는 휴학할 수 없어요 ", "detail": "휴학하면 지원이 끊겨요"}
    before = counsel_context(SID)
    assert edit(auth, post_award=[item, {"kind": "grade", "title": " "}]).json()["changed"]
    record = client.post(f"/admin/scholarships/{SID}/approve", json={}, headers=auth).json()["record"]
    assert [c["key"] for c in record["history"][0]["changes"]] == ["post_award"]
    shown = client.get(f"/scholarships/{SID}").json()["post_award"]
    assert [(i["kind"], i["title"]) for i in shown] == [("leave", "선발 후 1년 안에는 휴학할 수 없어요")]
    assert "휴학할 수 없어요" not in before + counsel_context(SID)


def test_edit_without_post_award_keeps_the_notice_value(auth):
    sid = "EX-2026-019"
    fields = client.get(f"/scholarships/{sid}").json()
    edits = fields_from_scholarship(BASE[sid]).model_dump()
    edits.pop("post_award")
    edits["amount"] = "학기당 500만원"
    client.post(f"/admin/scholarships/{sid}/approve", json={"fields": edits}, headers=auth)
    after = client.get(f"/scholarships/{sid}").json()
    assert after["amount"] == "학기당 500만원" and after["post_award"] == fields["post_award"] and after["post_award"]


def test_new_notice_can_have_post_award(auth):
    sid = register(auth, post_award=[{"kind": "report", "title": "매 학기 성적표를 내야 해요"}]).json()["scholarship"]["id"]
    assert client.get(f"/scholarships/{sid}").json()["post_award"][0]["title"] == "매 학기 성적표를 내야 해요"


def test_registered_recommendation_shows_on_the_notice(auth):
    saved = register(auth, recommendation="yes", recommendation_from="지도교수").json()["scholarship"]
    assert saved["application"]["recommendation"] == {"required": True, "from": "지도교수"}
    none = register(auth, name="추천서 없는 장학", recommendation="no", recommendation_from="무시").json()["scholarship"]
    assert none["application"]["recommendation"] == {"required": False, "from": None}


def test_registered_form_file_shows_as_a_form(auth):
    forms = [{"name": "자기소개서 양식", "required": True, "file": "자기소개서.pdf"}, {"name": "없는 파일 양식", "file": "nope.pdf"}]
    saved = register(auth, [("공고.pdf", PDF), ("자기소개서.pdf", PDF)], forms=forms).json()["scholarship"]
    assert saved["application"]["forms"] == [{
        "name": "자기소개서 양식", "required": True, "raw_file": "자기소개서.pdf", "download_url": None, "feedback_upload": True,
    }]
    attachments = client.get(f"/scholarships/{saved['id']}").json()["attachments"]
    assert any(a["name"] == "자기소개서.pdf" and a["label"] == "자기소개서 양식" for a in attachments)


def test_registered_prep_info_is_saved(auth):
    prep = {"purpose": "취지", "essays": [{"prompt": "지원 동기"}], "writing_rules": ["1쪽 이내"], "ai_policy": ""}
    saved = register(auth, [("공고.pdf", PDF)], prep=prep).json()["scholarship"]
    assert saved["purpose"] == "취지" and saved["application"]["essays"] == [{"title": None, "prompt": "지원 동기", "summary": None, "limit": None}]
    assert saved["application"]["writing_rules"] == ["1쪽 이내"] and saved["application"]["ai_policy"] is None


def test_registered_notice_can_join_a_group(auth):
    saved = register(auth, [("공고.pdf", PDF)], group_id="DAESAN-SCHOLARSHIP", posted_at="2026-09-01").json()["scholarship"]
    assert saved["group_id"] == "DAESAN-SCHOLARSHIP" and saved["posted_at"] == "2026-09-01"


def test_original_file_can_be_replaced_and_restored(auth):
    name = f"{SID}_notice.pdf"
    url = f"/admin/scholarships/{SID}/files/{quote(name)}"
    assert client.put(url, headers=auth, files={"file": ("새 공고.hwp", b"x")}).status_code == 422
    detail = client.put(url, headers=auth, files={"file": ("새 공고.pdf", PDF + b" new")}).json()
    replaced = next(a for a in detail["attachments"] if a["name"] == name)
    assert replaced["available"] and replaced["file_id"] is not None
    assert client.get(f"/scholarships/{SID}/files/{name}").content == PDF + b" new"
    again = client.put(url, headers=auth, files={"file": ("또.pdf", PDF + b" again")}).json()["attachments"]
    assert [a["name"] for a in again].count(name) == 1
    file_id = next(a["file_id"] for a in again if a["name"] == name)
    restored = client.delete(f"/admin/scholarships/{SID}/files/{file_id}", headers=auth).json()["attachments"]
    assert next(a for a in restored if a["name"] == name)["file_id"] is None


def test_unknown_file_cannot_be_replaced(auth):
    res = client.put(f"/admin/scholarships/{SID}/files/nope.pdf", headers=auth, files={"file": ("nope.pdf", PDF)})
    assert res.status_code == 422
