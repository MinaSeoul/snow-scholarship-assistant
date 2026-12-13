"""POST /feedback/fit 테스트 (실제 SNOWCHAT은 부르지 않음)

평가 요소별 적합성 분석. 재료는 초안 작성과 같고(프로필 마스터 자소서 + 경험 목록), 글은 쓰지 않는다.
담당: ③ SNOWCHAT (D 묶음)
"""
import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers import feedback as feedback_router
from app.routers.feedback import parse_fit
from app.services import profile_materials as materials
from app.services.scholarships import get_scholarship
from app.snowchat.client import SnowchatError, SnowchatSettings, get_snowchat_client
from app.snowchat.messages import evaluation_criteria
from tests.test_feedback_draft import EXP, GROWTH, Q1, STUDENT, SeqClient, db, post as _unused  # noqa: F401

client = TestClient(app)
SID = "EX-2026-023"  # 평가 요소 2개, AI 활용 규정 없음
CRITERIA = list(evaluation_criteria(get_scholarship(SID)))
SOURCES = {"list": EXP, "growth": GROWTH}
LABELS = {"list": "경험 목록", "growth": "성장 과정"}


def fit_json(rows=None, overall="청년회 활동은 잘 드러나요.", **extra) -> str:
    body = {
        "criteria": rows
        if rows is not None
        else [
            {"name": CRITERIA[0], "level": "enough", "why": "총무로 수련회를 2회 기획했어요.", "sources": [{"from": "list", "quote": Q1}], "ask": ""},
            {"name": CRITERIA[1], "level": "lacking", "why": "학업 계획 재료가 없어요.", "sources": [], "ask": "배우고 싶은 분야와 이유 적어 보기"},
        ],
        "overall": overall,
    }
    body.update(extra)
    return json.dumps(body, ensure_ascii=False)


@pytest.fixture
def configured(monkeypatch):
    settings = SnowchatSettings(snowchat_api_key="k", snowchat_draft_chatbot_id="333", snowchat_draft_api_key=None)
    monkeypatch.setattr(feedback_router, "get_settings", lambda: settings)


@pytest.fixture(autouse=True)
def _clear():
    yield
    app.dependency_overrides.clear()


def use(fake):
    app.dependency_overrides[get_snowchat_client] = lambda: fake
    return fake


def fit(**body):
    return client.post("/feedback/fit", json={"scholarship_id": SID, **body})


# ---------- 막기·재료 확인 ----------

def test_ai_policy_notice_is_blocked_without_calling(configured):
    fake = use(SeqClient(fit_json()))
    r = client.post("/feedback/fit", json={"scholarship_id": "EX-2026-026", "experiences": EXP})
    assert r.status_code == 200 and r.json()["blocked"] is True and "AI 활용 규정" in r.json()["reason"]
    assert r.json()["criteria"] == [] and fake.calls == []


def test_no_materials_unknown_notice_and_unknown_student(configured):
    fake = use(SeqClient(fit_json()))
    assert fit().status_code == 422
    assert fit(experiences=" \n").status_code == 422
    assert client.post("/feedback/fit", json={"scholarship_id": "NOPE", "experiences": EXP}).status_code == 404
    assert fit(student_id="NOPE-STUDENT", experiences=EXP).status_code == 404
    assert fake.calls == []


def test_notice_without_evaluation_criteria_is_422(configured, monkeypatch):
    fake = use(SeqClient(fit_json()))
    monkeypatch.setattr(feedback_router, "evaluation_criteria", lambda s: [])
    assert fit(experiences=EXP).status_code == 422 and fake.calls == []


# ---------- 정상 흐름 ----------

def test_levels_evidence_and_order_follow_the_notice(configured):
    fake = use(SeqClient(fit_json()))
    r = fit(experiences=EXP)
    assert r.status_code == 200
    body = r.json()
    assert [c["name"] for c in body["criteria"]] == CRITERIA
    first, second = body["criteria"]
    assert first["level"] == "enough" and first["evidence"] == [{"source": "list", "label": "경험 목록", "quote": Q1}]
    assert second["level"] == "lacking" and second["evidence"] == [] and second["ask"]
    assert body["overall"] and body["credits"] == 4.0 and body["blocked"] is False
    bot_id, messages = fake.calls[0]
    assert bot_id == "333" and len(messages) == 1
    sent = messages[0]["content"]
    assert "[모드] 적합성 분석" in sent and "[경험 목록]" in sent and "[분량]" not in sent and "[학생 메모]" not in sent
    assert sent.splitlines()[:3] == ["[요청 종류] 적합성 분석", "[직전 역할] 없음", "[현재 초안 유무] 없음"]  # 분류 노드가 읽는 머리 줄


def test_profile_master_essay_is_used_as_material(configured, db):
    materials.save_master(STUDENT, "growth", GROWTH)
    fake = use(SeqClient(fit_json([{"name": CRITERIA[0], "level": "partial", "why": "조율을 좋아한다고 썼어요.", "sources": [{"from": "growth", "quote": "사람들 사이를 조율하는 일을 좋아하게"}]}])))
    r = fit(student_id=STUDENT)
    assert r.status_code == 200
    assert "## growth |" in fake.last and GROWTH in fake.last
    assert r.json()["criteria"][0]["evidence"][0]["source"] == "growth"
    # 빠진 평가 요소는 분석하지 않았다고 채운다
    assert r.json()["criteria"][1]["level"] == "unverified"
    # 항목을 뺀 재료는 보내지 않는다
    again = fit(student_id=STUDENT, exclude_items=["growth"], experiences=EXP)
    assert again.status_code == 200 and GROWTH not in fake.last


def test_materials_are_not_logged(configured, caplog):
    use(SeqClient(fit_json()))
    with caplog.at_level(logging.INFO):
        assert fit(experiences=EXP).status_code == 200
    logged = "\n".join(r.getMessage() for r in caplog.records)
    assert '"feature": "feedback_fit"' in logged and Q1 not in logged and "청년회" not in logged


# ---------- 챗봇 오류 ----------

@pytest.mark.parametrize("kind,status", [("rate_limited", 429), ("timeout", 504), ("upstream", 502), ("no_credits", 503)])
def test_chatbot_errors_map_to_status(configured, kind, status):
    use(SeqClient(error=SnowchatError(kind, "x")))
    assert fit(experiences=EXP).status_code == status


def test_unreadable_answer_is_502(configured):
    use(SeqClient("분석 결과입니다. 잘 쓰셨어요."))
    assert fit(experiences=EXP).status_code == 502
    use(SeqClient(json.dumps({"criteria": [{"name": "없는 요소", "level": "enough", "sources": [{"from": "list", "quote": Q1}]}]}, ensure_ascii=False)))
    assert fit(experiences=EXP).status_code == 502


def test_not_configured_is_503(monkeypatch):
    monkeypatch.setattr(feedback_router, "get_settings", lambda: SnowchatSettings(snowchat_api_key="k", snowchat_draft_chatbot_id=None))
    use(SeqClient(fit_json()))
    assert fit(experiences=EXP).status_code == 503


# ---------- parse_fit ----------

def parse(rows, criteria=("글쓰기 능력", "학업 계획")):
    return parse_fit(json.dumps({"criteria": rows, "overall": "o"}, ensure_ascii=False), SOURCES, LABELS, list(criteria))


def test_fabricated_quote_is_dropped_and_level_lowered():
    out = parse([{"name": "글쓰기 능력", "level": "enough", "why": "w", "sources": [{"from": "list", "quote": "전국 대회에서 대상을 받았다"}]}])
    row = out["criteria"][0]
    assert row["level"] == "unverified" and row["evidence"] == []


def test_lacking_needs_no_evidence_and_partial_needs_some():
    out = parse([
        {"name": "글쓰기 능력", "level": "partial", "sources": [{"from": "list", "quote": Q1}]},
        {"name": "학업 계획", "level": "lacking", "why": "없음", "ask": "무엇을 배우고 싶은지"},
    ])
    assert [c["level"] for c in out["criteria"]] == ["partial", "lacking"]
    assert parse([{"name": "글쓰기 능력", "level": "partial"}, {"name": "학업 계획", "level": "lacking"}])["criteria"][0]["level"] == "unverified"


def test_wrong_from_is_fixed_and_short_quote_ignored():
    out = parse([{"name": "글쓰기 능력", "level": "enough", "sources": [{"from": "growth", "quote": "수련회 2회 기획"}, {"from": "list", "quote": "수련"}]}])
    ev = out["criteria"][0]["evidence"]
    assert ev == [{"source": "list", "label": "경험 목록", "quote": "수련회 2회 기획"}]


def test_unknown_level_and_invented_criteria():
    out = parse([
        {"name": "글쓰기 능력", "level": "great", "sources": [{"from": "list", "quote": Q1}]},
        {"name": "리더십", "level": "enough", "sources": [{"from": "list", "quote": Q1}]},
    ])
    assert [c["name"] for c in out["criteria"]] == ["글쓰기 능력", "학업 계획"]
    assert out["criteria"][0]["level"] == "unverified"  # 모르는 level은 믿지 않는다
    assert out["criteria"][1]["level"] == "unverified" and "분석하지 않았" in out["criteria"][1]["why"]


def test_name_variants_match_and_duplicates_keep_first():
    out = parse([
        {"name": "글쓰기 능력 (자기소개서)", "level": "lacking", "why": "첫째"},
        {"name": "글쓰기능력", "level": "enough", "why": "둘째", "sources": [{"from": "list", "quote": Q1}]},
    ])
    assert out["criteria"][0]["why"] == "첫째" and out["criteria"][0]["level"] == "lacking"


def test_blocked_unwrapped_and_limits():
    assert parse_fit(json.dumps({"blocked": True, "reason": "AI 활용 금지"}, ensure_ascii=False), SOURCES, LABELS, ["a"]) == {"blocked": "AI 활용 금지"}
    inner = json.dumps({"criteria": [{"name": "글쓰기 능력", "level": "lacking"}], "overall": "x"}, ensure_ascii=False)
    wrapped = json.dumps({"result": inner}, ensure_ascii=False)
    assert parse_fit(wrapped, SOURCES, LABELS, ["글쓰기 능력"])["criteria"][0]["level"] == "lacking"
    many = [{"from": "list", "quote": f"{Q1[:20]}"}] + [{"from": "growth", "quote": GROWTH[i : i + 10]} for i in range(0, 60, 10)]
    out = parse([{"name": "글쓰기 능력", "level": "enough", "sources": many}])
    assert len(out["criteria"][0]["evidence"]) == 3
    with pytest.raises(ValueError):
        parse_fit("{}", SOURCES, LABELS, ["a"])


def _with_notes(monkeypatch, *notes):
    from app.models import ExtraNote

    real = feedback_router.get_scholarship
    monkeypatch.setattr(
        feedback_router, "get_scholarship",
        lambda sid: (lambda s: s.model_copy(update={"extra_notes": [ExtraNote(kind=k, text=t) for k, t in notes]}) if s else s)(real(sid)),
    )


def test_extra_notes_reach_the_fit_request(configured, monkeypatch):
    _with_notes(monkeypatch, ("제출 서류", "추천서 1부를 함께 내세요"))
    fake = use(SeqClient(fit_json()))
    assert fit(experiences=EXP).status_code == 200
    assert "[기타 확인 사항]\n- [제출 서류] 추천서 1부를 함께 내세요" in fake.calls[0][1][0]["content"]


def test_fit_request_says_none_without_extra_notes(configured):
    fake = use(SeqClient(fit_json()))
    assert fit(experiences=EXP).status_code == 200
    assert "[기타 확인 사항] 없음" in fake.calls[0][1][0]["content"]
