"""판정 테스트

담당: ① 백엔드·판정
"""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.judge import judge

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


def test_missing_gpa_listed():
    body = client.get("/judge", params={"student_id": "VS-002", "scholarship_id": "DEMO-SCH-001"}).json()
    assert body["missing_fields"] == ["gpa_prev"]
    assert body["label"] == "확인 필요"
    gpa = next(c for c in body["conditions"] if c["field"] == "gpa_prev")
    assert gpa["result"] == "unknown" and gpa["evidence"]["page"] == 1


def test_unmet_beats_unknown():
    assert _run(gpa_prev=None, enrollment_status="휴학").status == "ineligible"


def test_gpa_boundary_is_inclusive():
    assert _run(gpa_prev=3.5).status == "eligible"
    assert _run(gpa_prev=3.49).status == "ineligible"


def test_grade_year_in():
    cond = {"grade_year_in": [3, 4]}
    assert _run(cond, grade_year=2).status == "ineligible"
    assert _run(cond, grade_year=4).status == "eligible"


def test_unsupported_condition_needs_check():
    r = _run({"income_bracket_max": 3})
    assert r.status == "needs_check" and r.missing_fields == []


def test_not_found():
    p = {"student_id": "VS-999", "scholarship_id": "DEMO-SCH-001"}
    assert client.get("/judge", params=p).status_code == 404
    p = {"student_id": "VS-001", "scholarship_id": "NOPE"}
    assert client.get("/judge", params=p).status_code == 404
