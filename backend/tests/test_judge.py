"""판정 테스트

담당: ① 백엔드·판정
"""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import ConditionReason
from app.services.judge import aggregate_status, judge

client = TestClient(app)
COND = {"enrollment_status": "재학", "gpa_prev_min": 3.5, "prev_semester_credits_min": 12}


def _run(cond=COND, **overrides):
    base = dict(enrollment_status="재학", grade_year=3, gpa_prev=4.0, gpa_total=3.9, prev_semester_credits=16)
    student = SimpleNamespace(**{**base, **overrides})
    return judge(student, cond, student_id="S", scholarship_id="X")


@pytest.mark.parametrize(
    "sid,status", [("VS-001", "eligible"), ("VS-002", "needs_check"), ("VS-003", "ineligible")]
)
def test_demo_students_via_api(sid, status):
    res = client.get("/judge", params={"student_id": sid, "scholarship_id": "DEMO-SCH-001"})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == status
    assert body["summary"]["total"] == 3
    assert body["scholarship_name"] == "데모 전용 가상 장학금"


def test_response_shape():
    body = client.get("/judge", params={"student_id": "VS-001", "scholarship_id": "DEMO-SCH-001"}).json()
    assert set(body) == {
        "student_id", "scholarship_id", "scholarship_name", "status", "label",
        "summary", "reasons", "missing_fields",
    }
    assert set(body["summary"]) == {"met", "unmet", "missing", "manual", "total"}
    assert set(body["reasons"][0]) == {
        "field", "type", "label", "operator", "required", "actual", "result", "message", "evidence",
    }
    assert all(r["type"] == "required" for r in body["reasons"])


def test_missing_gpa_listed():
    body = client.get("/judge", params={"student_id": "VS-002", "scholarship_id": "DEMO-SCH-001"}).json()
    assert body["missing_fields"] == ["gpa_prev"]
    assert body["label"] == "확인 필요"
    assert body["summary"] == {"met": 2, "unmet": 0, "missing": 1, "manual": 0, "total": 3}
    gpa = next(r for r in body["reasons"] if r["field"] == "gpa_prev")
    assert gpa["result"] == "missing" and gpa["operator"] == "gte"
    assert gpa["evidence"]["page"] == 1 and "3.5" in gpa["evidence"]["quote"]
    assert gpa["required"] == 3.5 and gpa["actual"] is None and gpa["label"] == "직전 학기 평점"
    enrollment = next(r for r in body["reasons"] if r["field"] == "enrollment_status")
    assert enrollment["evidence"] is None


def test_unmet_beats_missing():
    assert _run(gpa_prev=None, enrollment_status="휴학").status == "ineligible"


def test_gpa_boundary_is_inclusive():
    assert _run(gpa_prev=3.5).status == "eligible"
    assert _run(gpa_prev=3.49).status == "ineligible"


def test_grade_year_in():
    cond = {"grade_year_in": [3, 4]}
    assert _run(cond, grade_year=2).status == "ineligible"
    assert _run(cond, grade_year=4).status == "eligible"


def test_unsupported_condition_is_manual_and_needs_check():
    r = _run({"income_bracket_max": 3})
    assert r.status == "needs_check" and r.missing_fields == []
    assert r.reasons[0].result == "manual" and r.reasons[0].field == "income_bracket_max"
    assert r.summary.manual == 1


def _reason(result, type_="required"):
    return ConditionReason(field="gpa_prev", type=type_, result=result, message="m", label="l")


def test_aggregate_status_rules():
    assert aggregate_status([_reason("met")]) == "eligible"
    assert aggregate_status([_reason("met"), _reason("missing")]) == "needs_check"
    assert aggregate_status([_reason("met"), _reason("manual")]) == "needs_check"
    assert aggregate_status([_reason("missing"), _reason("unmet")]) == "ineligible"
    assert aggregate_status([]) == "eligible"


def test_preferred_conditions_do_not_affect_status():
    reasons = [_reason("met"), _reason("unmet", "preferred"), _reason("missing", "preferred")]
    assert aggregate_status(reasons) == "eligible"
    # 제외 조건에 해당(unmet)하면 미충족
    assert aggregate_status([_reason("met"), _reason("unmet", "exclude")]) == "ineligible"


def test_not_found():
    p = {"student_id": "VS-999", "scholarship_id": "DEMO-SCH-001"}
    assert client.get("/judge", params=p).status_code == 404
    p = {"student_id": "VS-001", "scholarship_id": "NOPE"}
    assert client.get("/judge", params=p).status_code == 404
