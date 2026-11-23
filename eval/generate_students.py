"""Reproduce the three MVP demo students.

This generator writes only synthetic, demo-only profiles. Expected scholarship
results intentionally live under eval/gold and are not embedded in profiles.
"""
from copy import deepcopy
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "data" / "students"

BASE_STUDENT = {
    "degree": "학부", "enrollment_status": "재학", "current_year": 3, "current_semester": 5,
    "completed_semesters": 4,
    "department": "컴퓨터과학전공", "gpa_prev": 4.1, "gpa_total": 3.9,
    "prev_semester_credits": 16.0, "is_graduating_semester": False,
    "admission_type": "신입", "income_bracket": 3,
    "hometown_region": "서울특별시", "residence_region": "서울특별시",
    "housing_type": "자취", "special_status": [], "employed": False,
    "volunteer_hours": 12.0, "activities": ["멘토링"], "scholarship_history": [],
    "demo_only": True,
}


def build_students() -> list[dict]:
    scenarios = [
        ("VS-0001", "가상 학생 A", "데모 조건을 모두 충족하는 지원 가능 테스트 사례", 4.1, 3.9),
        ("VS-0002", "가상 학생 B", "직전 학기 평점이 누락된 확인 필요 테스트 사례", None, 3.9),
        ("VS-0003", "가상 학생 C", "직전 학기 평점이 기준보다 낮은 미충족 테스트 사례", 2.6, 3.0),
    ]
    students = []
    for student_id, name, description, gpa_prev, gpa_total in scenarios:
        student = deepcopy(BASE_STUDENT)
        student.update(student_id=student_id, display_name=name,
                       scenario_description=description, gpa_prev=gpa_prev,
                       gpa_total=gpa_total)
        students.append(student)
    return students


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for student in build_students():
        path = OUTPUT_DIR / f"{student['student_id']}.json"
        path.write_text(json.dumps(student, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"generated {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
