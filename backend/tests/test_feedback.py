"""지원서 피드백 API 테스트 (실제 SNOWCHAT은 부르지 않음)

담당: ③ SNOWCHAT
"""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers import feedback as feedback_router
from app.routers.feedback import parse_review
from app.snowchat.client import ChatCompletion, SnowchatError, SnowchatSettings, get_snowchat_client
from app.snowchat.messages import build_application_context, evaluation_criteria
from app.services.scholarships import get_scholarship

client = TestClient(app)
SID = "EX-2026-023"  # 명도회: 장학 취지·평가 요소 있음, 문항 3개 (자기소개서 2 + 학업 계획서)
DRAFT = "저는 교회사를 전공하며 한국 천주교 평신도 운동의 역사를 연구하고 싶습니다. 지난 학기 학과 학술제에서 관련 발표를 했습니다."
CRITERIA = evaluation_criteria(get_scholarship(SID))


def review_json(**over) -> str:
    body = {
        "summary": "문항에는 답했지만 학업 계획이 구체적이지 않아요.",
        "question_fit": {"status": "충족", "advice": None},
        "criteria": [
            {"criterion": CRITERIA[0], "status": "충족", "evidence": "지난 학기 학과 학술제에서 관련 발표를 했습니다.", "advice": None},
            {"criterion": CRITERIA[1], "status": "보완 필요", "evidence": "지어낸 문장이에요.", "advice": "면접 준비 방향을 정리해 보세요."},
        ],
    }
    body.update(over)
    return json.dumps(body, ensure_ascii=False)


class FakeClient:
    def __init__(self, content: str = "", error: SnowchatError | None = None) -> None:
        self.content = content
        self.error = error
        self.calls: list[tuple[str, list[dict[str, str]]]] = []

    def chat(self, bot_id, messages):
        self.calls.append((bot_id, messages))
        if self.error:
            raise self.error
        return ChatCompletion(content=self.content, credits=3.1, elapsed_ms=900, http_status=200)


@pytest.fixture
def configured(monkeypatch):
    settings = SnowchatSettings(snowchat_api_key="k", snowchat_feedback_chatbot_id="111", snowchat_coach_chatbot_id="222")
    monkeypatch.setattr(feedback_router, "get_settings", lambda: settings)


def use(fake):
    app.dependency_overrides[get_snowchat_client] = lambda: fake


@pytest.fixture(autouse=True)
def _clear():
    yield
    app.dependency_overrides.clear()


# ---------- 맥락 블록 ----------

def test_application_context_has_purpose_criteria_and_selected_essay():
    s = get_scholarship(SID)
    ctx = build_application_context(s, essay_index=2)
    assert ctx.startswith(f"[장학금] {s.name} ({SID})")
    assert "[장학 취지] " + s.purpose in ctx
    assert all(c in ctx for c in CRITERIA)
    assert "학업 계획서" in ctx and "지원 동기" not in ctx  # 고른 문항만
    assert "[AI 활용 규정] 없음" in ctx


def test_application_context_without_essays_says_none():
    ctx = build_application_context(get_scholarship("EX-2026-005"))
    assert "[문항] 없음" in ctx


# ---------- 응답 검증 ----------

def test_parse_review_drops_invented_evidence_and_fills_missing_criteria():
    out = parse_review(review_json(), CRITERIA, DRAFT, has_question=True)
    rows = {r["criterion"]: r for r in out["criteria"]}
    assert [r["criterion"] for r in out["criteria"]] == CRITERIA  # 공고 순서 그대로, 빠짐없이
    assert rows[CRITERIA[0]]["evidence"] == "지난 학기 학과 학술제에서 관련 발표를 했습니다."
    assert rows[CRITERIA[1]]["evidence"] is None  # 초안에 없는 인용은 지움
    assert all(rows[c]["status"] == "판단 어려움" for c in CRITERIA[2:])


def test_parse_review_ignores_unknown_criteria_and_bad_status():
    raw = review_json(criteria=[
        {"criterion": "공고에 없는 요소", "status": "충족"},
        {"criterion": CRITERIA[0], "status": "완벽", "evidence": None},
    ])
    out = parse_review(raw, CRITERIA, DRAFT, has_question=True)
    assert len(out["criteria"]) == len(CRITERIA)
    assert out["criteria"][0]["status"] == "판단 어려움"


def test_parse_review_keeps_not_applicable_criteria():
    # 평가 요소는 공고 전체의 목록이라, 이 문항과 관계없는 요소는 챗봇이 「해당 없음」으로 답하고 서버가 그대로 둔다
    raw = review_json(criteria=[{"criterion": CRITERIA[0], "status": "해당 없음", "evidence": None, "advice": None}])
    out = parse_review(raw, CRITERIA, DRAFT, has_question=True)
    assert out["criteria"][0]["status"] == "해당 없음"
    assert out["criteria"][0]["advice"] is None


def test_parse_review_keeps_question_summary_only_with_a_question():
    import json
    raw = json.dumps({"summary": "총평", "question_summary": "구체적인 학업 계획(석·박사는 연구 계획 포함)", "criteria": []}, ensure_ascii=False)
    assert parse_review(raw, CRITERIA, DRAFT, has_question=True)["question_summary"] == "구체적인 학업 계획(석·박사는 연구 계획 포함)"
    assert parse_review(raw, CRITERIA, DRAFT, has_question=False)["question_summary"] is None


def test_parse_review_accepts_code_fence_and_rejects_garbage():
    assert parse_review("```json\n" + review_json() + "\n```", CRITERIA, DRAFT, True)["summary"]
    with pytest.raises(ValueError):
        parse_review("JSON이 아니에요", CRITERIA, DRAFT, True)


# ---------- /feedback/review ----------

def test_review_ok(configured):
    fake = FakeClient(review_json())
    use(fake)
    res = client.post("/feedback/review", json={"scholarship_id": SID, "essay_index": 0, "draft": DRAFT})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["essay_index"] == 0
    assert body["count"]["chars_with_spaces"] == len(DRAFT)
    assert body["question_fit"]["status"] == "충족"
    assert body["credits"] == 3.1
    bot_id, messages = fake.calls[0]
    assert bot_id == "111"
    assert "[초안]\n" + DRAFT in messages[0]["content"]
    assert "[글자 수] 공백 포함" in messages[0]["content"]


def test_review_defaults_to_first_essay(configured):
    use(FakeClient(review_json()))
    res = client.post("/feedback/review", json={"scholarship_id": SID, "draft": DRAFT})
    assert res.json()["essay_index"] == 0


def test_review_rejects_short_draft_and_unknown_essay(configured):
    use(FakeClient(review_json()))
    assert client.post("/feedback/review", json={"scholarship_id": SID, "draft": "짧아요"}).status_code == 422
    assert client.post("/feedback/review", json={"scholarship_id": SID, "essay_index": 9, "draft": DRAFT}).status_code == 422
    assert client.post("/feedback/review", json={"scholarship_id": "EX-9999-999", "draft": DRAFT}).status_code == 404


def test_review_bad_json_is_502(configured):
    use(FakeClient("문장으로만 답했어요."))
    res = client.post("/feedback/review", json={"scholarship_id": SID, "draft": DRAFT})
    assert res.status_code == 502


def test_review_not_configured_is_503(monkeypatch):
    monkeypatch.setattr(feedback_router, "get_settings", lambda: SnowchatSettings(snowchat_api_key="k", snowchat_feedback_chatbot_id=None))
    fake = FakeClient(review_json())
    use(fake)
    res = client.post("/feedback/review", json={"scholarship_id": SID, "draft": DRAFT})
    assert res.status_code == 503
    assert fake.calls == []


def test_review_does_not_log_draft(configured, caplog):
    use(FakeClient(review_json()))
    with caplog.at_level("INFO", logger="ssa.llm"):
        client.post("/feedback/review", json={"scholarship_id": SID, "draft": DRAFT})
    out = caplog.text
    assert '"feature": "feedback_review"' in out
    assert "학술제" not in out


# ---------- /feedback/coach ----------

def test_coach_attaches_context_once_and_keeps_history(configured):
    fake = FakeClient("다음 학기에는 어떤 대내외 활동을 할 계획이에요?")
    use(fake)
    history = [
        {"role": "user", "content": "소재 찾기를 시작할게요."},
        {"role": "assistant", "content": "졸업 후에 하고 싶은 일이 뭐예요?"},
    ]
    res = client.post("/feedback/coach", json={"scholarship_id": SID, "essay_index": 2, "message": "교회사 연구자요.", "history": history})
    assert res.status_code == 200, res.text
    assert res.json()["answer"].startswith("다음 학기")
    bot_id, messages = fake.calls[0]
    assert bot_id == "222"
    assert [m["role"] for m in messages] == ["user", "assistant", "user"]
    assert messages[0]["content"].startswith("[장학금]") and "학업 계획서" in messages[0]["content"]
    assert "[장학금]" not in messages[2]["content"]


def test_coach_maps_snowchat_errors(configured):
    use(FakeClient(error=SnowchatError("rate_limited", "x", 429, retry_after=7)))
    res = client.post("/feedback/coach", json={"scholarship_id": SID, "message": "시작할게요."})
    assert res.status_code == 429
    assert res.headers["Retry-After"] == "7"


def test_parse_review_guardrail_fail_template_shows_summary_only():
    raw = '{"summary": "개인정보로 보이는 내용이 있어서 점검하지 못했어요.", "question_fit": null, "criteria": []}'
    out = parse_review(raw, CRITERIA, DRAFT, has_question=True)
    assert out["criteria"] == [] and out["question_fit"] is None
    assert out["summary"].startswith("개인정보")


@pytest.mark.parametrize("wrap", ["result", "answer"])
def test_parse_review_unwraps_single_string_schema_field(wrap):
    raw = json.dumps({wrap: review_json()}, ensure_ascii=False)
    out = parse_review(raw, CRITERIA, DRAFT, has_question=True)
    assert out["summary"].startswith("문항에는")
    assert out["criteria"][0]["status"] == "충족"


def test_parse_review_reads_json_string_sub_fields():
    body = json.loads(review_json())
    raw = json.dumps({
        "summary": body["summary"],
        "question_fit": json.dumps(body["question_fit"], ensure_ascii=False),
        "criteria": json.dumps(body["criteria"], ensure_ascii=False),
    }, ensure_ascii=False)
    out = parse_review(raw, CRITERIA, DRAFT, has_question=True)
    assert out["question_fit"]["status"] == "충족"
    assert out["criteria"][0]["evidence"] == "지난 학기 학과 학술제에서 관련 발표를 했습니다."


# ---------- 경험 목록 ----------

def test_format_experiences_converts_spreadsheet_paste():
    from app.snowchat.messages import format_experiences
    pasted = "기간\t활동\t역할\r\n2025.03~12\t본당 청년회\t총무\n\n2025.09\t학과 학술제\t\n"
    assert format_experiences(pasted) == "기간 | 활동 | 역할\n2025.03~12 | 본당 청년회 | 총무\n2025.09 | 학과 학술제"
    assert format_experiences("  \n ") is None
    assert format_experiences(None) is None


def test_coach_sends_experiences_in_first_message_only(configured):
    fake = FakeClient("목록에서 맞는 경험을 골라 볼게요.")
    use(fake)
    history = [
        {"role": "user", "content": "소재 찾기를 시작할게요."},
        {"role": "assistant", "content": "어떤 경험을 먼저 볼까요?"},
    ]
    res = client.post("/feedback/coach", json={
        "scholarship_id": SID, "message": "청년회요.", "history": history,
        "experiences": "활동\t역할\n본당 청년회\t총무",
    })
    assert res.status_code == 200, res.text
    _, messages = fake.calls[0]
    assert "[경험 목록]\n활동 | 역할\n본당 청년회 | 총무" in messages[0]["content"]
    assert "[경험 목록]" not in messages[2]["content"]


def test_coach_without_experiences_says_none(configured):
    fake = FakeClient("시작할게요.")
    use(fake)
    client.post("/feedback/coach", json={"scholarship_id": SID, "message": "소재 찾기를 시작할게요."})
    assert "[경험 목록] 없음" in fake.calls[0][1][0]["content"]


def test_coach_rejects_too_long_experiences(configured):
    use(FakeClient("x"))
    res = client.post("/feedback/coach", json={"scholarship_id": SID, "message": "시작", "experiences": "가" * 4001})
    assert res.status_code == 422


# ---------- v2: 구체화 질문(B), 분량 맞추기(C), 글의 구성(D), 여러 문항(F) ----------

LONG = (
    "저는 교회사를 공부하는 학생입니다. 열심히 활동했습니다. "
    "지난 학기 학과 학술제에서 교회 신문의 평신도 기사를 정리해 발표했습니다. "
    "앞으로는 일제강점기 평신도 단체를 연구하고 싶습니다."
)


def v2_json(**over) -> str:
    body = json.loads(review_json())
    body.update({
        "vague": [{"no": 2, "question": "어떤 활동을 몇 번, 어떤 역할로 했나요?"}, {"no": 99, "question": "없는 문장"}],
        "trim": [{"no": 1, "reason": "다른 문장과 겹쳐요"}, {"no": 1, "reason": "중복"}],
        "expand": [{"target": CRITERIA[1], "advice": "성적과 학업 태도를 보여 주세요"}],
        "plan_check": [{"step": "지금까지의 준비", "status": "있음", "advice": None}, {"step": "장학금이 주는 도움", "status": "없음", "advice": "아직 안 썼어요"}],
        "cross_check": [{"type": "중복", "essays": [0, 2], "detail": "학술제 발표가 두 문항에 같이 나와요"}, {"type": "중복", "essays": [7], "detail": "없는 문항"}],
    })
    body.update(over)
    return json.dumps(body, ensure_ascii=False)


def test_review_v2_maps_sentence_numbers_and_computes_trim(configured):
    fake = FakeClient(v2_json())
    use(fake)
    res = client.post("/feedback/review", json={"scholarship_id": SID, "essay_index": 2, "draft": LONG, "limit_override": "100자 이내"})
    assert res.status_code == 200, res.text
    body = res.json()
    sent = fake.calls[0][1][0]["content"]
    assert "[문장 목록]\n1. (" in sent and "자) 저는 교회사를 공부하는 학생입니다." in sent
    # B: 번호 → 초안 원문 문장, 없는 번호는 버림
    assert body["vague"] == [{"sentence": "열심히 활동했습니다.", "chars": len("열심히 활동했습니다."), "question": "어떤 활동을 몇 번, 어떤 역할로 했나요?"}]
    # C: 직접 입력 분량, 넘침, 줄일 후보 1번(중복 제거), 줄인 뒤 길이는 코드 계산
    c = body["count"]
    assert c["limit"] == "100자 이내" and c["limit_source"] == "직접 입력" and c["limit_status"] == "over"
    fix = body["length_fix"]
    assert fix["status"] == "over" and fix["target"] == 100 and fix["current"] == len(LONG)
    assert [t["sentence"] for t in fix["trim"]] == ["저는 교회사를 공부하는 학생입니다."]
    assert fix["after_trim"] == len(LONG) - len("저는 교회사를 공부하는 학생입니다. ")
    assert fix["expand"] == []  # 넘칠 때는 더 보여 줄 곳을 받지 않음
    # D: plan을 안 보냈으니 무시, F: 다른 문항을 안 보냈으니 무시
    assert body["plan_check"] == [] and body["cross_check"] == []


def test_review_v2_under_limit_gives_expand_not_trim(configured):
    use(FakeClient(v2_json()))
    res = client.post("/feedback/review", json={"scholarship_id": SID, "essay_index": 2, "draft": LONG, "limit_override": "500자 이상"})
    fix = res.json()["length_fix"]
    assert fix["status"] == "under" and fix["target"] == 500 and fix["trim"] == []
    assert fix["expand"] == [{"target": CRITERIA[1], "advice": "성적과 학업 태도를 보여 주세요"}]


def test_review_v2_plan_and_cross_check_when_sent(configured):
    fake = FakeClient(v2_json())
    use(fake)
    res = client.post("/feedback/review", json={
        "scholarship_id": SID, "essay_index": 2, "draft": LONG,
        "plan": "글의 구성 제안\n1. 목표: ...\n2. 지금까지의 준비: ...",
        "other_answers": [{"essay_index": 0, "draft": "지원 동기 초안이에요. 학술제 발표를 했어요."}, {"essay_index": 2, "draft": "같은 문항은 무시"}, {"essay_index": 9, "draft": "없는 문항은 무시"}],
    })
    body = res.json()
    assert [p["status"] for p in body["plan_check"]] == ["있음", "없음"]
    assert body["cross_check"] == [{"type": "중복", "essays": [0, 2], "detail": "학술제 발표가 두 문항에 같이 나와요"}]
    sent = fake.calls[0][1][0]["content"]
    assert "[글의 구성]\n글의 구성 제안" in sent
    assert "[다른 문항 초안]\n- 문항 0 |" in sent and "같은 문항은 무시" not in sent and "없는 문항은 무시" not in sent
    assert body["length_fix"] is None  # 분량 제한 없음


def test_review_announced_limit_wins_over_override(configured, monkeypatch):
    s = get_scholarship(SID).model_copy(deep=True)  # 원본(캐시될 수 있음)을 바꾸지 않는다
    s.application.essays[2].limit = "1,000자 이내"
    monkeypatch.setattr(feedback_router, "get_scholarship", lambda _id: s)
    use(FakeClient(v2_json()))
    res = client.post("/feedback/review", json={"scholarship_id": SID, "essay_index": 2, "draft": LONG, "limit_override": "10자 이내"})
    c = res.json()["count"]
    assert c["limit"] == "1,000자 이내" and c["limit_source"] == "공고" and c["limit_status"] == "ok"


# ---------- 지원서 전체 범위 · 이전 정리 (작성 화면) ----------

def test_context_numbers_essays_by_original_index():
    s = get_scholarship(SID)
    one = build_application_context(s, essay_index=2)
    assert '- 문항 2 | 학업 계획서' in one and "문항 0" not in one
    all_ = build_application_context(s, essay_index=None)
    assert all(f"- 문항 {i} |" in all_ for i in range(3))


def test_coach_scope_all_sends_every_essay(configured):
    fake = FakeClient("어떤 경험부터 이야기할까요?")
    use(fake)
    res = client.post("/feedback/coach", json={"scholarship_id": SID, "scope": "all", "essay_index": 1, "carry_over": "무시돼야 함", "message": "소재 찾기를 시작할게요."})
    assert res.status_code == 200, res.text
    first = fake.calls[0][1][0]["content"]
    assert all(f"- 문항 {i} |" in first for i in range(3))
    assert "[범위] 지원서 전체 (문항 3개)" in first
    assert "[이전 정리] 없음" in first and "무시돼야 함" not in first


def test_coach_sends_other_materials_block(configured):
    fake = FakeClient("이미 나눈 문항은 건너뛰고 다음 문항부터 물을게요.")
    use(fake)
    others = "- 문항 1 (지원 동기): 본당 청년회 총무로 수련회 2회를 기획 → 책임감"
    client.post("/feedback/coach", json={"scholarship_id": SID, "scope": "all", "other_materials": others, "message": "소재 찾기를 시작할게요."})
    assert "[다른 문항 소재]\n" + others in fake.calls[0][1][0]["content"]
    client.post("/feedback/coach", json={"scholarship_id": SID, "scope": "all", "message": "소재 찾기를 시작할게요."})
    assert "[다른 문항 소재] 없음" in fake.calls[1][1][0]["content"]


def test_coach_essay_scope_carries_over(configured):
    fake = FakeClient("그 경험에서 맡은 역할은 무엇이었나요?")
    use(fake)
    carry = '- 문항 2 (학업 계획서): "학술제에서 교회 신문 기사를 정리했어요" → 지금까지의 준비'
    client.post("/feedback/coach", json={"scholarship_id": SID, "essay_index": 2, "carry_over": carry, "message": "소재 찾기를 시작할게요."})
    first = fake.calls[0][1][0]["content"]
    assert "[범위] 문항 하나" in first and "- 문항 2 | 학업 계획서" in first and "- 문항 0 |" not in first
    assert "[이전 정리]\n" + carry in first


def test_coach_default_scope_still_first_essay(configured):
    fake = FakeClient("x")
    use(fake)
    client.post("/feedback/coach", json={"scholarship_id": SID, "message": "시작"})
    first = fake.calls[0][1][0]["content"]
    assert "- 문항 0 |" in first and "- 문항 1 |" not in first


def test_parse_review_labels_document_and_interview_criteria():
    criteria = ["교회에 가치 있다고 판단되는 주제 연구", "학업 성적 우수", "면접 태도", "가계 곤란 정도", "리더십"]
    raw = review_json(criteria=[
        {"criterion": criteria[0], "status": "충족", "evidence": None},
        {"criterion": criteria[1], "status": "판단 어려움", "advice": "성적 증명서로 평가돼요."},
        {"criterion": criteria[2], "status": "판단 어려움"},
        {"criterion": criteria[3], "status": "보완 필요", "advice": "형편을 구체적으로 써 보세요."},
        {"criterion": criteria[4], "status": "판단 어려움"},
    ])
    rows = {r["criterion"]: r for r in parse_review(raw, criteria, DRAFT, has_question=True)["criteria"]}
    assert rows[criteria[1]]["status"] == "서류로 평가"
    assert rows[criteria[1]]["advice"] == "성적 증명서로 평가돼요."  # 챗봇 조언이 있으면 그대로
    assert rows[criteria[2]]["status"] == "면접으로 평가"
    assert rows[criteria[2]]["advice"]  # 없으면 기본 안내
    assert rows[criteria[3]]["status"] == "보완 필요"  # 챗봇이 글로 판단한 요소는 그대로
    assert rows[criteria[4]]["status"] == "판단 어려움"


def test_parse_review_fills_missing_document_criterion_as_document():
    criteria = ["교회에 가치 있다고 판단되는 주제 연구", "학업 성적 우수"]
    raw = review_json(criteria=[{"criterion": criteria[0], "status": "충족"}])
    rows = {r["criterion"]: r for r in parse_review(raw, criteria, DRAFT, has_question=True)["criteria"]}
    assert rows[criteria[1]]["status"] == "서류로 평가"
