"""실제 가상 학생(VirtualStudent)에서 필요한 특성만 바꿔 쓰는 테스트 도우미

테스트가 "VS-0010은 6년제 약학부"처럼 학생 ID에 특성을 묶어 두면, 가상 학생을 새로 설계할 때마다 테스트가 깨진다.
이 도우미는 기준 학생에 필요한 값만 덮어써서, 테스트가 자기가 확인하려는 특성을 직접 정하게 한다.
"""
import json
from pathlib import Path

from app.models import VirtualStudent
from app.services.mock_portal import get_student

_ACADEMICS = Path(__file__).resolve().parents[2] / "data" / "sookmyung_academics.json"
_PROGRAM_LENGTH_YEARS = {"약학부": 6}
_FIELD_ORDER = ["인문", "자연", "예체능"]


def _affiliation(majors: list[str] | None) -> dict:
    """전공 목록에 맞는 소속·계열·수업 연한 (eval/generate_students.py와 같은 규칙)."""
    if not majors:
        return {"college": None, "department": None, "academic_fields": None, "program_length_years": None}
    catalog = json.loads(_ACADEMICS.read_text(encoding="utf-8"))
    where = {major: (college, department, info["academic_fields"])
             for college, departments in catalog.items()
             for department, info in departments.items()
             for major in info["majors"]}
    unknown = [major for major in majors if major not in where]
    if unknown:
        raise ValueError(f"학과 사전에 없는 전공 {unknown}")
    college, department, _ = where[majors[0]]
    fields = sorted({field for major in majors for field in where[major][2]}, key=_FIELD_ORDER.index)
    return {"college": college, "department": department, "academic_fields": fields,
            "program_length_years": _PROGRAM_LENGTH_YEARS.get(department, 4)}


def profile(base_id: str = "VS-0001", **updates) -> VirtualStudent:
    """기준 학생(base_id)에서 updates만 바꾼 학생. majors를 바꾸면 소속·계열·수업 연한도 함께 맞춘다."""
    student = get_student(base_id)
    assert student is not None, base_id
    if "majors" in updates:
        updates = {**_affiliation(updates["majors"]), **updates}
    return student.model_copy(update=updates)
