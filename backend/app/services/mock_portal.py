"""File-backed repository for demo-only virtual student profiles."""
from pathlib import Path
from typing import Any
import json
import logging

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


def list_students_from_files() -> list[VirtualStudent]:
    paths = sorted(STUDENTS_DIR.glob("VS-*.json"))
    students = [_read_student(path) for path in paths]
    return sorted(students, key=lambda student: student.student_id)  # 이름이 섞여 있어(시연용 눈송이) 학번 순


def get_student_from_files(student_id: str) -> VirtualStudent | None:
    prefix, separator, digits = student_id.partition("-")
    if separator != "-" or prefix != "VS" or len(digits) != 4 or not digits.isdigit():
        return None
    path = STUDENTS_DIR / f"{student_id}.json"
    return _read_student(path) if path.is_file() else None


# ---------- DB가 켜져 있으면 DB, 아니면 파일 ----------


def list_students() -> list[VirtualStudent]:
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_students

            return sorted(read_students(get_engine()), key=lambda student: student.student_id)
        except Exception:
            logging.getLogger("ssa.mock_portal").exception("DB에서 학생을 읽지 못해 파일에서 읽어요")
    return list_students_from_files()


def get_student(student_id: str) -> VirtualStudent | None:
    """SSA가 쓰는 학생 프로필: 포털 값 위에 학생이 SSA에서 직접 입력한 항목을 덮어 쓴다 (services/profile_edits.py)."""
    student = get_portal_student(student_id)
    if student is None:
        return None
    from app.services.profile_edits import apply_edits

    return apply_edits(student)


def get_portal_student(student_id: str) -> VirtualStudent | None:
    """포털 값만 (직접 입력을 덮어 쓰기 전)."""
    prefix, separator, digits = student_id.partition("-")
    if separator != "-" or prefix != "VS" or len(digits) != 4 or not digits.isdigit():
        return None
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_student

            return read_student(get_engine(), student_id)
        except Exception:
            logging.getLogger("ssa.mock_portal").exception("DB에서 학생을 읽지 못해 파일에서 읽어요")
    return get_student_from_files(student_id)
