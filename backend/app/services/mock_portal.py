"""File-backed repository for demo-only virtual student profiles."""
from pathlib import Path
from typing import Any
import json

from pydantic import BaseModel, ConfigDict, Field, ValidationError

STUDENTS_DIR = Path(__file__).resolve().parents[3] / "data" / "students"


class VirtualStudent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: str = Field(pattern=r"^VS-\d{3}$")
    display_name: str
    scenario_description: str
    degree: str | None
    enrollment_status: str | None
    grade_year: int | None = Field(default=None, ge=1, le=4)
    department: str | None
    gpa_prev: float | None = Field(default=None, ge=0, le=4.5)
    gpa_total: float | None = Field(default=None, ge=0, le=4.5)
    prev_semester_credits: int | None = Field(default=None, ge=0)
    is_graduating_semester: bool | None
    admission_type: str | None
    income_bracket: int | None = Field(default=None, ge=1, le=10)
    hometown_region: str | None
    residence_region: str | None
    housing_type: str | None
    special_status: list[str] | None
    employed: bool | None
    volunteer_hours: int | None = Field(default=None, ge=0)
    activities: list[str] | None
    demo_only: bool


class StudentSummary(BaseModel):
    student_id: str
    display_name: str
    scenario_description: str
    grade_year: int | None
    enrollment_status: str | None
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
    return student


def list_students() -> list[VirtualStudent]:
    return [_read_student(path) for path in sorted(STUDENTS_DIR.glob("VS-*.json"))]


def get_student(student_id: str) -> VirtualStudent | None:
    if not student_id.startswith("VS-") or "/" in student_id or "\\" in student_id:
        return None
    path = STUDENTS_DIR / f"{student_id}.json"
    return _read_student(path) if path.is_file() else None
