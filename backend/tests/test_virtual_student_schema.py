import pytest
from pydantic import ValidationError

from app.models import VirtualStudent
from app.services.mock_portal import VirtualStudent as MockPortalVirtualStudent, get_student


def student(**overrides):
    data = {
        "student_id": "VS-0001",
        "display_name": "가상 학생",
        "enrollment_status": "재학",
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
        ("completed_semesters", 0),
        ("income_bracket", 11),
        ("enrollment_status", "자퇴"),
        ("special_status", ["기타"]),
    ],
)
def test_agreed_student_constraints_are_enforced(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        VirtualStudent.model_validate(student(**{field: value}))
