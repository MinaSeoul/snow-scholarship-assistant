"""목록 상담(/chat/overview)과 보충값 재판정 (실제 API는 부르지 않음)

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


def overview(question: str, **extra):
    return client.post("/chat/overview", json={"student_id": "VS-0008", "question": question, **extra})


def test_overview_without_supplements(fake):
    res = overview("이번 주에 뭐부터 준비해요?")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["answer"] == "설명이에요." and body["changed"] == [] and body["supplements"] == {
        "gpa_total": None, "gpa_total_43": None}
    assert fake.calls[0][0] == "59859"
    assert "[상담 범위] 맞춤 목록" in fake.context and "[학생이 알려 준 값] 없음" in fake.context
    summary = next(line for line in fake.context.splitlines() if line.startswith("[내 판정 요약]"))
    assert all(str(n) in summary for n in body["counts"].values())


def test_gpa_on_4_3_scale_changes_ex_2026_026(fake):
    body = overview("전체 평점 3.8/4.3이에요", entry="calendar").json()
    assert body["supplements"]["gpa_total_43"] == 3.8
    changed = {c["scholarship_id"]: c for c in body["changed"]}
    assert "EX-2026-026" in changed
    # 화면(changed)과 챗봇이 받은 맥락 블록이 같은 장학금을 말한다
    for c in body["changed"]:
        assert f"{c['name']} | {c['scholarship_id']} | {c['before']} → {c['after']}" in fake.context
    assert "[상담 범위] 캘린더" in fake.context
    assert "전체 평점 3.8 (4.3 만점, 포털 미확인)" in fake.context


def test_supplements_are_carried_by_the_client(fake):
    first = overview("평점 3.8/4.3이에요").json()
    again = overview("그럼 마감 빠른 건?", supplements=first["supplements"]).json()
    assert [c["scholarship_id"] for c in again["changed"]] == [c["scholarship_id"] for c in first["changed"]]


def test_number_without_scale_is_asked_again(fake):
    history = [{"role": "user", "content": "뭐 신청할 수 있어요?"},
               {"role": "assistant", "content": "전체 평점을 알려 주시면 다시 계산해 드릴게요."}]
    body = overview("3.8이에요", history=history).json()
    assert body["changed"] == [] and body["supplements"]["gpa_total_43"] is None
    assert "계산에 넣지 않음: 4.3 만점인지 4.5 만점인지 확인 필요" in fake.calls[-1][1][0]["content"]


def test_portal_value_wins(fake):
    body = client.post("/chat/overview", json={
        "student_id": "VS-0001", "question": "평점 4.2/4.3이에요"}).json()  # VS-0001은 포털 값 3.54가 있음
    assert body["changed"] == []


@pytest.mark.parametrize("payload, code", [
    ({"question": "x" * 1001}, 422),
    ({"question": "평점", "supplements": {"income_bracket": 1}}, 422),
    ({"question": "평점", "entry": "detail"}, 422),
    ({"question": "   "}, 422),
])
def test_input_validation(fake, payload, code):
    assert client.post("/chat/overview", json={"student_id": "VS-0008", **payload}).status_code == code


def test_overview_needs_the_list_bot(monkeypatch):
    monkeypatch.setattr(get_settings(), "snowchat_list_chatbot_id", None)
    assert overview("질문").status_code == 503


def test_counsel_rejudges_with_supplements(fake):
    res = client.post("/chat/counsel", json={
        "student_id": "VS-0008", "scholarship_id": "EX-2026-026", "question": "전체 평점 3.8/4.3이면요?"})
    assert res.status_code == 200, res.text
    body = res.json()
    gpa = next(r for r in body["reasons"] if r["field"] == "gpa_total_43")
    assert gpa["result"] == "met" and body["supplements"]["gpa_total_43"] == 3.8
    assert "[학생이 알려 준 값] 전체 평점 3.8 (4.3 만점, 포털 미확인)" in fake.context
