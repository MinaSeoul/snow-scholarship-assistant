"""SNOWCHAT 호출 모듈 테스트 (실제 API는 부르지 않음)

담당: ③ SNOWCHAT
"""
import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.snowchat.client import ChatCompletion, SnowchatClient, SnowchatError, get_snowchat_client
from app.snowchat.messages import build_counsel_messages, trim_history
from profile_factory import profile

client = TestClient(app)
OK_BODY = {"choices": [{"message": {"content": "설명이에요."}}], "credits": 5.3}


class FakeClient:
    def __init__(self, error: SnowchatError | None = None) -> None:
        self.error = error
        self.calls: list[tuple[str, list[dict[str, str]]]] = []

    def chat(self, bot_id: str, messages: list[dict[str, str]]) -> ChatCompletion:
        self.calls.append((bot_id, messages))
        if self.error:
            raise self.error
        return ChatCompletion(content="설명이에요.", credits=5.3, elapsed_ms=1200, http_status=200)


@pytest.fixture
def fake():
    f = FakeClient()
    app.dependency_overrides[get_snowchat_client] = lambda: f
    yield f
    app.dependency_overrides.clear()


def _ask(sid: str, question: str = "지원할 수 있어요?", history=None, nid: str = "EX-2026-017"):
    return client.post(
        "/chat/counsel",
        json={"student_id": sid, "scholarship_id": nid, "question": question, "history": history or []},
    )


# --- 맥락 블록 ---------------------------------------------------------------

@pytest.mark.parametrize(
    "sid,nid,status,head,ask",
    [
        ("VS-0001", "EX-2026-017", "needs_check", "[판정] 확인 전 (needs_check) — 충족 1 · 미충족 0 · 정보 부족 0 · 직접 확인 1", "[프로필에서 입력할 정보] 없음"),
        ("VS-0012", "EX-2026-017", "ineligible", "[판정] 지원 불가 (ineligible) — 충족 0 · 미충족 1 · 정보 부족 0", "[프로필에서 입력할 정보] 없음"),
    ],
)
def test_counsel_context_per_demo_student(fake, sid, nid, status, head, ask):
    res = _ask(sid, nid=nid)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == status  # 챗봇 답과 상관없이 코드 판정 그대로
    assert body["answer"] == "설명이에요."
    assert body["credits"] == 5.3

    _, messages = fake.calls[0]
    content = messages[0]["content"]
    assert messages[0]["role"] == "user"
    assert content.startswith("[장학금] ") and f"({nid})" in content.splitlines()[0]
    assert head in content
    assert ask in content
    assert content.endswith("[학생 질문] 지원할 수 있어요?")


def test_counsel_context_asks_for_missing_department(fake, monkeypatch):
    # 전공이 비어 있는 학생은 가상 학생 12명에 없어서, 그 상황을 직접 만들어 쓴다
    monkeypatch.setattr("app.routers.chat.get_student", lambda student_id: profile(majors=None))
    res = _ask("VS-0001", nid="IN-2026-002")
    assert res.status_code == 200 and res.json()["status"] == "needs_check"
    content = fake.calls[0][1][0]["content"]
    assert "[판정] 확인 전 (needs_check) — 충족 1 · 미충족 0 · 정보 부족 1 · 직접 확인 1" in content
    # 학과는 포털 칸이라 프로필 입력으로 안내하지 않는다. 정보 부족 조건은 [확인할 조건]에 남는다
    assert "[프로필에서 입력할 정보] 없음" in content and "| 정보 부족 |" in content


def test_counsel_context_lists_missing_profile_inputs(fake):
    # VS-0007은 학자금 지원구간을 입력하지 않은 학생 (SSA 직접 입력 칸)
    _ask("VS-0007", nid="IN-2026-004")
    content = fake.calls[0][1][0]["content"]
    assert "[프로필에서 입력할 정보] 학자금 지원구간" in content


def test_context_quotes_evidence_for_unchecked_condition(fake):
    _ask("VS-0005")
    content = fake.calls[0][1][0]["content"]
    assert "직접 확인" in content and "학생 값 없음" in content
    assert '근거 "엔지니어링 및 에너지 분야 관련 학과 재학생" (공고문 1쪽)' in content
    assert "[충족한 조건] 학적(재학)" in content


def test_context_has_no_full_profile(fake):
    _ask("VS-0001")
    content = fake.calls[0][1][0]["content"]
    for private in ("경제학부", "서울특별시", "멘토링", "눈송이", "noonsong0522"):
        assert private not in content


# --- 대화 기록 ---------------------------------------------------------------

def test_history_is_sent_and_context_attached_once(fake):
    history = [
        {"role": "user", "content": "첫 질문"},
        {"role": "assistant", "content": "첫 답"},
    ]
    _ask("VS-0005", "전공이 공학이면요?", history)
    messages = fake.calls[0][1]
    assert [m["role"] for m in messages] == ["user", "assistant", "user"]
    assert messages[0]["content"].endswith("[학생 질문] 첫 질문")
    assert messages[2]["content"] == "전공이 공학이면요?"
    assert sum("[판정]" in m["content"] for m in messages) == 1


def test_trim_history_keeps_recent_and_starts_with_user():
    class T:
        def __init__(self, role, content):
            self.role, self.content = role, content

    turns = [T("user" if i % 2 == 0 else "assistant", str(i)) for i in range(9)]  # u a u a u a u a u
    trimmed = trim_history(turns, limit=4)  # 마지막 4개: a u a u → 앞 assistant 제거
    assert [t["content"] for t in trimmed] == ["6", "7", "8"]
    assert trimmed[0]["role"] == "user"


def test_build_messages_without_history():
    messages = build_counsel_messages("[판정] X", "질문")
    assert messages == [{"role": "user", "content": "[판정] X\n\n[학생 질문] 질문"}]


# --- 오류 처리 ---------------------------------------------------------------

@pytest.mark.parametrize(
    "kind,code",
    [
        ("timeout", 504), ("upstream", 502), ("network", 502), ("bad_response", 502), ("not_configured", 503),
        ("rejected", 400), ("no_credits", 503), ("rate_limited", 429), ("maintenance", 503),
    ],
)
def test_counsel_errors_map_to_http(kind, code):
    app.dependency_overrides[get_snowchat_client] = lambda: FakeClient(SnowchatError(kind, "x"))
    try:
        res = _ask("VS-0001")
    finally:
        app.dependency_overrides.clear()
    assert res.status_code == code
    assert "detail" in res.json()


def test_counsel_rate_limit_passes_retry_after():
    app.dependency_overrides[get_snowchat_client] = lambda: FakeClient(
        SnowchatError("rate_limited", "x", 429, retry_after=12)
    )
    try:
        res = _ask("VS-0001")
    finally:
        app.dependency_overrides.clear()
    assert res.status_code == 429
    assert res.headers["Retry-After"] == "12"


def test_counsel_unknown_student_is_404(fake):
    assert _ask("VS-9999").status_code == 404
    assert fake.calls == []  # 판정이 실패하면 챗봇을 부르지 않음


def test_counsel_rejects_empty_question(fake):
    assert _ask("VS-0001", "   ").status_code == 422
    assert fake.calls == []


# --- HTTP 클라이언트 ----------------------------------------------------------

def _client(handler) -> SnowchatClient:
    return SnowchatClient("test-key", "https://example.test/v1/gateway", retry_delay=0, transport=httpx.MockTransport(handler))


def test_client_parses_answer_and_credits():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["Authorization"]
        return httpx.Response(200, json=OK_BODY)

    result = _client(handler).chat("58345", [{"role": "user", "content": "q"}])
    assert result.content == "설명이에요." and result.credits == 5.3
    assert seen["url"] == "https://example.test/v1/gateway/chatbots/58345/chat/completions/"
    assert seen["auth"] == "Bearer test-key"


def test_client_retries_once_on_502():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(502) if len(calls) == 1 else httpx.Response(200, json=OK_BODY)

    assert _client(handler).chat("1", []).content == "설명이에요."
    assert len(calls) == 2


@pytest.mark.parametrize(
    "code,kind",
    [
        (401, "upstream"), (403, "upstream"), (404, "upstream"), (500, "upstream"), (504, "upstream"),
        (400, "rejected"), (402, "no_credits"), (429, "rate_limited"), (503, "maintenance"),
    ],
)
def test_client_does_not_retry_except_502(code, kind):
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(code)

    with pytest.raises(SnowchatError) as err:
        _client(handler).chat("1", [])
    assert err.value.kind == kind and err.value.http_status == code
    assert len(calls) == 1


def test_client_reads_retry_after_on_429():
    with pytest.raises(SnowchatError) as err:
        _client(lambda r: httpx.Response(429, headers={"Retry-After": "7"})).chat("1", [])
    assert err.value.retry_after == 7


def test_client_returns_finish_reason():
    body = {"choices": [{"message": {"content": "부분 응답"}, "finish_reason": "length"}], "credits": 1.0}
    result = _client(lambda r: httpx.Response(200, json=body)).chat("1", [])
    assert result.finish_reason == "length"


def test_client_timeout_is_not_retried():
    calls = []

    def handler(request):
        calls.append(1)
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(SnowchatError) as err:
        _client(handler).chat("1", [])
    assert err.value.kind == "timeout"
    assert len(calls) == 1


def test_client_without_key_is_not_configured():
    with pytest.raises(SnowchatError) as err:
        SnowchatClient(None).chat("1", [])
    assert err.value.kind == "not_configured"


def test_client_bad_response():
    with pytest.raises(SnowchatError) as err:
        _client(lambda r: httpx.Response(200, json={"choices": []})).chat("1", [])
    assert err.value.kind == "bad_response"


# --- 근거 원문 위치 (파일 + 쪽수) ---

from types import SimpleNamespace

import pytest as _pytest

from app.snowchat.messages import _evidence, source_label


@_pytest.mark.parametrize(
    ("file", "label"),
    [
        (None, "공고문"),
        ("EX-2026-005_notice.pdf", "공고문"),
        ("EX-2026-014_guide.pdf", "안내문"),
        ("EX-2026-009_notice_1.pdf", "공고문 1"),
        ("EX-2026-025_guide_2.pdf", "안내문 2"),
        ("IN-2026-005_essay_form.hwp", "자기소개서 양식"),
        ("EX-2026-001_poster.png", "첨부 문서"),
    ],
)
def test_source_label(file, label):
    assert source_label(file) == label


def test_source_label_without_file_field_is_neutral():
    # 판정 결과가 아직 file을 넘기지 않으면 공고문이라고 단정하지 않는다
    assert source_label() == "원문"


def _reason(**ev):
    return SimpleNamespace(evidence=SimpleNamespace(**ev))


def test_evidence_includes_file_and_page():
    r = _reason(quote="부모모두외국인전형 입학생 제외", page=1, file="IN-2026-005_guide.pdf")
    assert _evidence(r) == '근거 "부모모두외국인전형 입학생 제외" (안내문 1쪽)'


def test_evidence_numbered_file_uses_comma():
    r = _reason(quote="직전 학기 평점 3.0 이상", page=2, file="EX-2026-009_notice_1.pdf")
    assert _evidence(r) == '근거 "직전 학기 평점 3.0 이상" (공고문 1, 2쪽)'


def test_evidence_without_page():
    r = _reason(quote="재학생", page=None, file=None)
    assert _evidence(r) == '근거 "재학생" (공고문)'


def test_trim_history_drops_oldest_turns_when_the_character_total_is_too_long():
    from app.snowchat.messages import MAX_COACH_HISTORY_CHARS, trim_history

    class T:
        def __init__(self, role, content):
            self.role, self.content = role, content

    turns = [T("user" if i % 2 == 0 else "assistant", "가" * 4000) for i in range(10)]
    kept = trim_history(turns, limit=30, max_chars=MAX_COACH_HISTORY_CHARS)
    assert sum(len(t["content"]) for t in kept) <= MAX_COACH_HISTORY_CHARS
    assert kept and kept[0]["role"] == "user"  # 맨 앞은 user
    assert kept[-1]["content"] == turns[-1].content or kept[-1]["role"] == "assistant"  # 가장 최근 쪽이 남는다
    short = [T("user", "안녕"), T("assistant", "네")]
    assert len(trim_history(short, limit=30, max_chars=MAX_COACH_HISTORY_CHARS)) == 2  # 정상 대화는 그대로


def test_context_explains_why_a_valued_condition_is_manual():
    """학생 값이 있는데 직접 확인이면(예외 조항) 이유를 맥락에 넣는다. 없으면 챗봇이 미충족으로 말해 버린다."""
    from app.services.judge import judge
    from app.services.mock_portal import get_student
    from app.services.scholarships import get_scholarship
    from app.snowchat.messages import build_context

    result = judge(get_student("VS-0004"), get_scholarship("EX-2026-022"), student_id="VS-0004")
    line = next(l for l in build_context(result).splitlines() if l.startswith("- 전체 평점"))
    assert "| 직접 확인 |" in line and "학생 3.3" in line
    assert "| 설명 " in line and "예외 조항" in line

    # 값이 없는 직접 확인(코드가 판정하지 않는 조건)에는 설명을 붙이지 않는다
    plain = [l for l in build_context(result).splitlines() if "| 직접 확인 |" in l and "학생 값 없음" in l]
    assert all("| 설명 " not in l for l in plain)
