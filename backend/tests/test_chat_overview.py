"""목록 상담(/chat/overview)과 공고 상담 입력 (실제 API는 부르지 않음)

담당: ③ SNOWCHAT
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.snowchat.client import ChatCompletion, get_settings, get_snowchat_client

client = TestClient(app)


class FakeClient:
    def __init__(self) -> None:
        self.calls: list[tuple[str, list[dict[str, str]]]] = []

    def chat(self, bot_id: str, messages: list[dict[str, str]]) -> ChatCompletion:
        self.calls.append((bot_id, messages))
        return ChatCompletion(content="설명이에요.", credits=6.0, elapsed_ms=900, http_status=200)

    @property
    def context(self) -> str:
        return self.calls[-1][1][0]["content"]


@pytest.fixture
def fake(monkeypatch):
    monkeypatch.setattr(get_settings(), "snowchat_list_chatbot_id", "59859")
    f = FakeClient()
    app.dependency_overrides[get_snowchat_client] = lambda: f
    yield f
    app.dependency_overrides.clear()


def overview(question: str, student_id: str = "VS-0009", **extra):
    return client.post("/chat/overview", json={"student_id": student_id, "question": question, **extra})


def test_overview_sends_the_list_context_to_the_list_bot(fake):
    res = overview("이번 주에 뭐부터 준비해요?")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["answer"] == "설명이에요." and body["profile_fields"] == []
    assert "changed" not in body and "supplements" not in body
    assert fake.calls[0][0] == "59859"
    assert "[상담 범위] 맞춤 목록" in fake.context
    summary = next(line for line in fake.context.splitlines() if line.startswith("[내 판정 요약]"))
    assert all(str(n) in summary for n in body["counts"].values())


def test_calendar_scope(fake):
    overview("마감 빠른 건?", entry="calendar")
    assert "[상담 범위] 캘린더" in fake.context


def test_portal_gpa_is_never_asked_and_numbers_in_chat_do_not_rejudge(fake):
    # VS-0009(1학년 1학기)는 포털 평점이 아직 없다. 채팅에 평점을 적어도 판정은 그대로고, 프로필 입력 칸으로도 내지 않는다
    first = overview("뭐 신청할 수 있어요?").json()
    again = overview("전체 평점 3.8/4.3이에요").json()
    assert again["counts"] == first["counts"] and again["profile_fields"] == []
    assert "[프로필에서 입력할 정보] 없음" in fake.context


def test_missing_profile_inputs_are_listed(fake):
    body = overview("확인 필요가 뭐예요?", student_id="VS-0005").json()  # EX-2026-007: 특수 자격 정보 없음
    assert body["profile_fields"] == ["특수 자격"]
    assert "[프로필에서 입력할 정보] 특수 자격 (확인 전 1건)" in fake.context


@pytest.mark.parametrize("payload, code", [
    ({"question": "x" * 1001}, 422),
    ({"question": "평점", "entry": "detail"}, 422),
    ({"question": "   "}, 422),
])
def test_input_validation(fake, payload, code):
    assert client.post("/chat/overview", json={"student_id": "VS-0009", **payload}).status_code == code


def test_overview_needs_the_list_bot(monkeypatch):
    monkeypatch.setattr(get_settings(), "snowchat_list_chatbot_id", None)
    assert overview("질문").status_code == 503


def test_counsel_keeps_the_portal_judgment(fake):
    res = client.post("/chat/counsel", json={
        "student_id": "VS-0009", "scholarship_id": "EX-2026-026", "question": "전체 평점 3.8/4.3이면요?"})
    assert res.status_code == 200, res.text
    body = res.json()
    gpa = next(r for r in body["reasons"] if r["field"] == "gpa_total_43")
    assert gpa["result"] == "missing" and "supplements" not in body
    assert "[학생이 알려 준 값]" not in fake.context


# ---------- 확인 버튼: 챗봇이 [확인 버튼 공고ID 번호]를 붙이면 서버가 검증해서 버튼 데이터로 ----------

def _open_item_with_manual(student_id="VS-0008"):
    """마감 전 확인 전 공고 중 직접 확인 조건이 2묶음 이상인 것 (날짜에 따라 바뀌어서 그때그때 고른다)."""
    from app.services.judge import judge
    from app.services.mock_portal import get_student
    from app.services.scholarships import get_scholarship
    from app.snowchat.messages import manual_groups

    for item in client.get("/list", params={"student_id": student_id}).json()["items"]:
        if item["closed"] or item["status"] != "needs_check":
            continue
        groups = manual_groups(judge(get_student(student_id), get_scholarship(item["scholarship_id"]), student_id=student_id))
        if len(groups) >= 2:
            return item, groups
    pytest.skip("직접 확인 조건이 있는 마감 전 공고가 없음")


def reply_with(fake, text):
    fake.chat = lambda bot_id, messages: (fake.calls.append((bot_id, messages)), ChatCompletion(
        content=text, credits=6.0, elapsed_ms=900, http_status=200))[1]


def test_check_tag_becomes_a_verified_button_and_is_removed_from_answer(fake):
    item, groups = _open_item_with_manual()
    sid = item["scholarship_id"]
    reply_with(fake, f"판정은 그대로 확인 전이에요. 아래 버튼으로 확인하면 판정에 반영돼요.\n[확인 버튼 {sid} 2]")
    body = overview("저 그 조건 맞아요").json()
    assert "[확인 버튼" not in body["answer"] and body["answer"].endswith("반영돼요.")
    text, kind, keys = groups[1]
    assert body["check_suggestions"] == [
        {"scholarship_id": sid, "name": item["name"], "text": text, "type": kind, "keys": keys},
    ]
    # 맥락에도 같은 번호가 붙어 있다
    line = next(l for l in fake.context.splitlines() if f"| {sid} |" in l and "확인할 것" in l)
    assert "직접 확인 1:" in line


def test_check_tag_without_number_lists_all_groups(fake):
    item, groups = _open_item_with_manual()
    reply_with(fake, f"상세 원문을 확인해 주세요. [확인 버튼 {item['scholarship_id']}]")
    body = overview("이거 어떻게 확인해요?").json()
    assert [s["text"] for s in body["check_suggestions"]] == [g[0] for g in groups][:5]


def test_made_up_tags_are_dropped(fake):
    reply_with(fake, "답이에요. [확인 버튼 XX-2026-999 1] [확인 버튼 EX-2026-001]")
    body = overview("저 해당돼요").json()
    assert body["answer"] == "답이에요."
    # 목록에 없거나 확인 전이 아닌 공고는 버튼을 만들지 않는다
    assert all(s["scholarship_id"] != "XX-2026-999" for s in body["check_suggestions"])


def test_parse_check_tags():
    from app.snowchat.messages import parse_check_tags

    clean, tags = parse_check_tags("A예요.\n[확인 버튼 EX-2026-004 2]\n[확인 버튼 EX-2026-004 2] [확인 버튼 IN-2026-001]")
    assert clean == "A예요."
    assert tags == [("EX-2026-004", 2), ("IN-2026-001", None)]
