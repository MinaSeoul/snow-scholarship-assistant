import pytest
from pydantic import ValidationError

from app.models import VirtualStudent
from app.services.mock_portal import VirtualStudent as MockPortalVirtualStudent, get_student


def student(**overrides):
    data = {
        "student_id": "VS-0001",
        "display_name": "가상 학생",
        "enrollment_status": "재학",
        "current_year": 3,
        "current_semester": 5,
        "completed_semesters": 4,
        "income_bracket": 0,
        "prev_semester_credits": 12.5,
        "volunteer_hours": 0.5,
        "special_status": ["차상위"],
    }
    data.update(overrides)
    return data


def test_mock_portal_uses_shared_student_model() -> None:
    assert MockPortalVirtualStudent is VirtualStudent


def test_mock_portal_rejects_real_student_id() -> None:
    assert get_student("RS-1234") is None


@pytest.mark.parametrize("student_id", ["VS-0000", "VS-9999", "RS-1234"])
def test_four_digit_student_ids_are_valid(student_id: str) -> None:
    assert VirtualStudent.model_validate(student(student_id=student_id)).student_id == student_id


@pytest.mark.parametrize("student_id", ["VS-001", "VS-12345", "RS-123", "ST-1234"])
def test_invalid_student_ids_are_rejected(student_id: str) -> None:
    with pytest.raises(ValidationError):
        VirtualStudent.model_validate(student(student_id=student_id))


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("current_semester", 13),
        ("completed_semesters", -1),
        ("current_year", 7),
        ("enrollment_status", "자퇴"),
        ("special_status", ["기타"]),
    ],
)
def test_agreed_student_constraints_are_enforced(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        VirtualStudent.model_validate(student(**{field: value}))


def test_income_bracket_11_means_information_unavailable() -> None:
    assert VirtualStudent.model_validate(student(income_bracket=11)).income_bracket == 11


def test_first_semester_student_can_have_zero_completed_semesters() -> None:
    assert VirtualStudent.model_validate(student(completed_semesters=0)).completed_semesters == 0


def test_scholarship_history_v2() -> None:
    profile = VirtualStudent.model_validate(student(scholarship_history=[{
        "scholarship_name": "교내 성적우수장학금",
        "benefit_type": "등록금",
        "semester": "2026-1",
        "amount": 1_000_000,
        "currently_receiving": True,
    }]))
    assert profile.scholarship_history and profile.scholarship_history[0].currently_receiving is True
