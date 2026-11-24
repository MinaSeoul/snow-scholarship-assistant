"""조건 연결표(data/condition_links.json) 테스트"""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import Scholarship
from app.services import condition_links
from app.services.condition_links import ConditionLinkError, effective_conditions
from app.services.scholarships import get_scholarship

client = TestClient(app)


def _reason(student_id: str, scholarship_id: str, field: str) -> tuple[str, dict]:
    body = client.get("/judge", params={"student_id": student_id, "scholarship_id": scholarship_id}).json()
    return body["status"], next(r for r in body["reasons"] if r["field"] == field)


def test_every_link_matches_original_evidence():
    for (sid, index), link in condition_links.load_links().items():
        scholarship = get_scholarship(sid)
        assert scholarship is not None, sid
        assert scholarship.conditions[index].evidence == link.evidence, (sid, index)


def test_links_do_not_change_original_scholarship():
    scholarship = get_scholarship("EX-2026-016")
    assert scholarship.conditions[0].field == "other" and scholarship.conditions[0].judgeable is False
    assert effective_conditions(scholarship)[0].field == "nationality"
    assert client.get("/scholarships/EX-2026-016").json()["conditions"][0]["field"] == "other"


def test_foreign_nationality_is_not_concluded_unmet():
    _, reason = _reason("VS-0008", "EX-2026-016", "nationality")
    assert reason["result"] == "manual" and reason["actual"] == "베트남" and reason["label"] == "국적"
    assert "복수국적" in reason["message"]
    assert reason["evidence"]["quote"] == "대한민국 국적의 만 18세~ 30세 (공고일 기준)"


def test_korean_nationality_is_met():
    _, reason = _reason("VS-0001", "EX-2026-016", "nationality")
    assert reason["result"] == "met"


def test_dual_nationality_exception_keeps_needs_check():
    status, reason = _reason("VS-0008", "EX-2026-025", "nationality")
    assert status == "needs_check" and reason["result"] == "manual"


def test_six_year_program_is_excluded():
    status, reason = _reason("VS-0010", "EX-2026-019", "program_length_years")
    assert status == "ineligible" and reason["result"] == "unmet" and reason["actual"] == 6


def test_department_names_are_mapped_to_sookmyung_majors():
    status, reason = _reason("VS-0002", "EX-2026-021", "majors")
    assert status == "needs_check" and reason["result"] == "met" and reason["actual"] == ["인공지능공학부"]
    _, reason = _reason("VS-0001", "EX-2026-021", "majors")
    assert reason["result"] == "unmet"


def test_instrumental_or_vocal_majors():
    _, reason = _reason("VS-0011", "EX-2026-016", "majors")
    assert reason["result"] == "met"
    _, reason = _reason("VS-0001", "EX-2026-016", "majors")
    assert reason["result"] == "unmet"


def test_future_enrollment_plan_is_not_judged_from_profile():
    body = client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "IN-2026-004"}).json()
    leave = next(r for r in body["reasons"] if r["type"] == "exclude" and r["field"] == "other")
    assert leave["result"] == "manual"
    assert body["status"] == "needs_check" and body["summary"]["auto_cleared"] is True and body["summary"]["to_check"] == 1


def test_multi_child_without_label_is_not_concluded_unmet():
    _, reason = _reason("VS-0001", "EX-2026-008", "special_status")
    assert reason["result"] == "manual"


def test_natural_science_engineering_departments():
    _, reason = _reason("VS-0003", "IN-2026-001", "department")
    assert reason["result"] == "met"
    _, reason = _reason("VS-0004", "IN-2026-001", "department")
    assert reason["result"] == "unmet"
    _, reason = _reason("VS-0010", "IN-2026-001", "department")
    assert reason["result"] == "manual" and "프로필 정보만으로는 알 수 없어요" in reason["message"]


def test_changed_evidence_skips_link():
    scholarship = get_scholarship("EX-2026-016")
    original = scholarship.conditions[0].model_copy(update={"evidence": "다른 문구"})
    changed = scholarship.model_copy(update={"conditions": [original]})
    assert effective_conditions(changed) == [original]


def test_link_to_unknown_field_is_rejected(tmp_path):
    path = tmp_path / "links.json"
    path.write_text(
        '{"links": [{"scholarship_id": "X", "condition_index": 0, "evidence": "e", "action": "map",'
        ' "field": "birth_date", "op": "==", "value": 1, "rationale": "r"}]}',
        encoding="utf-8",
    )
    with pytest.raises(ConditionLinkError):
        condition_links.load_links.__wrapped__(path)


def test_scholarship_without_links_is_unchanged():
    scholarship = Scholarship.model_validate(get_scholarship("EX-2026-017").model_dump())
    assert effective_conditions(scholarship) == scholarship.conditions


def test_auto_cleared_needs_at_least_one_profile_condition():
    body = client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "EX-2026-003"}).json()
    assert body["status"] == "needs_check" and body["summary"]["met"] == 0
    assert body["summary"]["auto_cleared"] is False and body["summary"]["to_check"] == 2


def test_check_items_name_what_to_confirm():
    body = client.get("/judge", params={"student_id": "VS-0012", "scholarship_id": "IN-2026-002"}).json()
    assert body["status"] == "needs_check" and body["summary"]["to_check"] == 2
    assert body["check_items"] == ["학과 정보 없음", "가정형편이 어려운 학생"]
    body = client.get("/judge", params={"student_id": "VS-0001", "scholarship_id": "IN-2026-004"}).json()
    assert body["check_items"] == ["제외 대상: 2026학년도 2학기(~2027.02.28)까지 제적"]
    assert client.get("/judge", params={"student_id": "VS-0006", "scholarship_id": "EX-2026-017"}).json()["status"] == "ineligible"
