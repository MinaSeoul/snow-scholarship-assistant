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


def overview(question: str, student_id: str = "VS-0008", **extra):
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
    # VS-0008은 포털 평점이 비어 있다. 채팅에 평점을 적어도 판정은 그대로고, 프로필 입력 칸으로도 내지 않는다
    first = overview("뭐 신청할 수 있어요?").json()
    again = overview("전체 평점 3.8/4.3이에요").json()
    assert again["counts"] == first["counts"] and again["profile_fields"] == []
    assert "[프로필에서 입력할 정보] 없음" in fake.context


def test_missing_profile_inputs_are_listed(fake):
    body = overview("확인 필요가 뭐예요?", student_id="VS-0005").json()  # EX-2026-007: 특수 자격 정보 없음
    assert body["profile_fields"] == ["특수 자격"]
    assert "[프로필에서 입력할 정보] 특수 자격 (확인 필요 1건)" in fake.context


@pytest.mark.parametrize("payload, code", [
    ({"question": "x" * 1001}, 422),
    ({"question": "평점", "entry": "detail"}, 422),
    ({"question": "   "}, 422),
])
def test_input_validation(fake, payload, code):
    assert client.post("/chat/overview", json={"student_id": "VS-0008", **payload}).status_code == code


def test_overview_needs_the_list_bot(monkeypatch):
    monkeypatch.setattr(get_settings(), "snowchat_list_chatbot_id", None)
    assert overview("질문").status_code == 503


def test_counsel_keeps_the_portal_judgment(fake):
    res = client.post("/chat/counsel", json={
        "student_id": "VS-0008", "scholarship_id": "EX-2026-026", "question": "전체 평점 3.8/4.3이면요?"})
    assert res.status_code == 200, res.text
    body = res.json()
    gpa = next(r for r in body["reasons"] if r["field"] == "gpa_total_43")
    assert gpa["result"] == "missing" and "supplements" not in body
    assert "[학생이 알려 준 값]" not in fake.context
