"""File-backed repository for demo-only virtual student profiles."""
from pathlib import Path
from typing import Any
import json

from pydantic import BaseModel, ValidationError

from app.models import EnrollmentStatus, StudentId, VirtualStudent

STUDENTS_DIR = Path(__file__).resolve().parents[3] / "data" / "students"


class StudentSummary(BaseModel):
    student_id: StudentId
    display_name: str
    scenario_description: str | None
    current_semester: int | None
    completed_semesters: int | None
    enrollment_status: EnrollmentStatus | None
    gpa_prev: float | None


class StudentDataError(RuntimeError):
    """Raised when a checked-in demo profile does not match the schema."""


def _read_student(path: Path) -> VirtualStudent:
    try:
        raw: Any = json.loads(path.read_text(encoding="utf-8"))
        student = VirtualStudent.model_validate(raw)
    except (OSError, json.JSONDecodeError, ValidationError) as exc:
        raise StudentDataError(f"Invalid virtual student data: {path.name}") from exc
    if not student.demo_only:
        raise StudentDataError(f"Virtual student must be marked demo_only: {path.name}")
    if not student.student_id.startswith("VS-") or path.stem != student.student_id:
        raise StudentDataError(f"Invalid virtual student identity: {path.name}")
    return student


def list_students() -> list[VirtualStudent]:
    paths = sorted(STUDENTS_DIR.glob("VS-*.json"))
    students = [_read_student(path) for path in paths]
    return sorted(students, key=lambda student: student.display_name)


def get_student(student_id: str) -> VirtualStudent | None:
    prefix, separator, digits = student_id.partition("-")
    if separator != "-" or prefix != "VS" or len(digits) != 4 or not digits.isdigit():
        return None
    path = STUDENTS_DIR / f"{student_id}.json"
    return _read_student(path) if path.is_file() else None
