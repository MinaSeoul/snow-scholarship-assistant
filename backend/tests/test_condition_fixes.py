"""택일 묶음과 비교 방식 바로잡기 (data/condition_links.json) 테스트"""
from fastapi.testclient import TestClient

from app.main import app
from app.services import condition_links
from app.services.condition_links import ConditionLink, alternative_groups
from app.services.judge import judge
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship
from app.snowchat.messages import build_context
from profile_factory import profile

client = TestClient(app)


def _judge(student_id: str, scholarship_id: str) -> dict:
    return client.get("/judge", params={"student_id": student_id, "scholarship_id": scholarship_id}).json()


def test_groups_match_original_evidence():
    for sid in ("EX-2026-002", "EX-2026-005", "EX-2026-014", "EX-2026-018"):
        assert alternative_groups(get_scholarship(sid)), sid


def test_alternative_group_without_any_met_is_not_eligible():
    assert _judge("VS-0001", "EX-2026-018")["status"] == "needs_check"


def _income_link(monkeypatch):
    links = dict(condition_links.load_links())
    cond = get_scholarship("EX-2026-018").conditions[3]
    links[("EX-2026-018", 3)] = ConditionLink(
        scholarship_id="EX-2026-018", condition_index=3, evidence=cond.evidence, action="map",
        field="income_bracket", op="<=", value=3, rationale="테스트")
    monkeypatch.setattr(condition_links, "load_links", lambda path=None: links)


def test_alternative_group_needs_only_one_met(monkeypatch):
    _income_link(monkeypatch)
    body = _judge("VS-0004", "EX-2026-018")
    waived = [r for r in body["reasons"] if r["waived"]]
    assert len(waived) == 1 and waived[0]["label"] == "학업성적이 우수" and waived[0]["result"] == "manual"
    assert body["summary"]["waived"] == 1 and body["summary"]["manual"] == 1


def test_waived_is_listed_separately_in_chat_context(monkeypatch):
    _income_link(monkeypatch)
    context = build_context(judge(get_student("VS-0004"), get_scholarship("EX-2026-018"), student_id="VS-0004"))
    assert "판정 제외 1" in context and "[판정 제외(택일)] 학업성적이 우수(직접 확인)" in context


def test_multi_child_list_comparison():
    result = judge(profile(special_status=["다자녀"]), get_scholarship("EX-2026-008"), student_id="VS-0001")
    assert next(r for r in result.reasons if r.field == "special_status").result == "met"


def test_stx_targets_fourth_semester():
    fourth = profile(current_year=2, current_semester=4, completed_semesters=3)
    reason = next(r for r in judge(fourth, get_scholarship("EX-2026-013"), student_id="VS-0001").reasons
                  if r.field == "current_semester")
    assert reason.result == "met"
    graduating = profile(current_year=4, current_semester=8, completed_semesters=7, is_graduating_semester=True)
    reason = next(r for r in judge(graduating, get_scholarship("EX-2026-013"), student_id="VS-0001").reasons
                  if r.field == "current_semester")
    assert reason.result == "manual"


def test_doosan_targets_second_semester():
    fourth = profile(current_year=2, current_semester=4, completed_semesters=3)
    result = judge(fourth, get_scholarship("EX-2026-019"), student_id="VS-0001")
    assert next(r for r in result.reasons if r.field == "current_semester").result == "unmet"
    second = profile(current_year=1, current_semester=2, completed_semesters=1)
    result = judge(second, get_scholarship("EX-2026-019"), student_id="VS-0001")
    assert next(r for r in result.reasons if r.field == "current_semester").result == "met"


def test_transfer_exclusion_uses_admission_type():
    transfer = get_student("VS-0001").model_copy(update={"admission_type": "편입"})
    result = judge(transfer, get_scholarship("EX-2026-026"), student_id="VS-0001")
    assert any(r.field == "admission_type" and r.result == "unmet" for r in result.reasons)
