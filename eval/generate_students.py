from copy import deepcopy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "data" / "students"
SUMMARY_PATH = ROOT / "eval" / "reports" / "virtual_students.md"
ACADEMICS_PATH = ROOT / "data" / "sookmyung_academics.json"

BASE_STUDENT = {
    "degree": "학부", "enrollment_status": "재학", "current_year": 2, "current_semester": 4,
    "completed_semesters": 3, "majors": ["컴퓨터과학전공"], "gpa_prev": 3.8,
    "gpa_total": 3.7, "prev_semester_credits": 15.0, "is_graduating_semester": False,
    "admission_type": "신입",
    "income_bracket": 3, "nationality": "대한민국", "hometown_region": "서울특별시",
    "residence_region": "서울특별시", "housing_type": "자취", "special_status": [],
    "employed": False, "volunteer_hours": 20.0, "activities": ["교내 멘토링"],
    "can_attend_required_programs": True,
    "scholarship_history": [], "demo_only": True,
}

PROGRAM_LENGTH_YEARS = {"약학부": 6}

SCENARIOS = [
    ("컴퓨터과학전공과 경영학부를 복수전공하는 성적우수 재학생", {"majors": ["컴퓨터과학전공", "경영학부"]}),
    ("인공지능공학부 2학년 재학생", {"majors": ["인공지능공학부"], "current_semester": 3, "completed_semesters": 2}),
    ("성적 기준 미달 가능성이 있는 통계학과 재학생", {"majors": ["통계학과"], "gpa_prev": 2.4, "gpa_total": 2.5}),
    ("경영학부 차상위 재학생", {"majors": ["경영학부"], "income_bracket": 2, "special_status": ["차상위"]}),
    ("화학과 대학원 과정 재학생", {"majors": ["화학과"], "degree": "대학원", "current_year": 2, "current_semester": 3, "completed_semesters": 2}),
    ("휴학 중인 역사문화학과 학생", {"majors": ["역사문화학과"], "enrollment_status": "휴학"}),
    ("법학부 4학년 졸업학기 학생", {"majors": ["법학부"], "current_year": 4, "current_semester": 8, "completed_semesters": 7, "is_graduating_semester": True}),
    ("베트남 국적의 부모모두외국인전형 학생", {"majors": ["중어중문학부"], "admission_type": "부모모두외국인전형", "nationality": "베트남"}),
    ("강원 고성군에 사는 가족자원경영학과 다자녀 가구 학생", {"majors": ["가족자원경영학과"], "hometown_region": "강원특별자치도 고성군", "residence_region": "강원특별자치도 고성군", "special_status": ["다자녀"], "income_bracket": 6}),
    ("6년제 약학부 1학년 2학기 학생", {"majors": ["약학부"], "current_year": 1, "current_semester": 2, "completed_semesters": 1}),
    ("피아노과(기악) 1학년 학생", {"majors": ["피아노과"], "current_year": 1, "current_semester": 2, "completed_semesters": 1}),
    ("소득구간과 주요 정보가 미입력된 학생", {"income_bracket": 11, "majors": None, "gpa_prev": None, "gpa_total": None, "prev_semester_credits": None, "special_status": None, "activities": None}),
]


def load_catalog() -> dict:
    return json.loads(ACADEMICS_PATH.read_text(encoding="utf-8"))


def fill_affiliation(student: dict, catalog: dict) -> None:
    majors = student.get("majors")
    if not majors:
        student.update(college=None, department=None, academic_fields=None, program_length_years=None)
        return
    where = {major: (college, department, info["academic_fields"])
             for college, departments in catalog.items()
             for department, info in departments.items()
             for major in info["majors"]}
    unknown = [major for major in majors if major not in where]
    if unknown:
        raise ValueError(f"{student['student_id']}: 학과 사전에 없는 전공 {unknown}")
    college, department, _ = where[majors[0]]
    fields = sorted({field for major in majors for field in where[major][2]}, key=["인문", "자연", "예체능"].index)
    student.update(college=college, department=department, academic_fields=fields,
                   program_length_years=PROGRAM_LENGTH_YEARS.get(department, 4))


def build_students() -> list[dict]:
    catalog = load_catalog()
    students = []
    for index, (description, overrides) in enumerate(SCENARIOS, start=1):
        student = deepcopy(BASE_STUDENT)
        student.update(overrides)
        student.update(student_id=f"VS-{index:04d}", display_name=f"가상 학생 {index:02d}", scenario_description=description)
        fill_affiliation(student, catalog)
        students.append(student)
    return students


def validate_academics(students: list[dict]) -> None:
    catalog = json.loads(ACADEMICS_PATH.read_text(encoding="utf-8"))
    major_fields = {}
    for college, departments in catalog.items():
        for department, info in departments.items():
            for major in info["majors"]:
                major_fields[major] = set(info["academic_fields"])
    for student in students:
        college = student.get("college")
        department = student.get("department")
        majors = student.get("majors")
        fields = set(student.get("academic_fields") or [])
        if college is None and department is None and majors is None:
            continue
        if college not in catalog or department not in catalog[college]:
            raise ValueError(f"{student['student_id']}: 등록되지 않은 소속 {college} / {department}")
        unknown = [major for major in majors or [] if major not in major_fields]
        if unknown:
            raise ValueError(f"{student['student_id']}: 등록되지 않은 전공 {unknown}")
        expected_fields = set().union(*(major_fields[major] for major in majors or []))
        if fields != expected_fields:
            raise ValueError(f"{student['student_id']}: 전공 계열 불일치 {fields} != {expected_fields}")


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    students = build_students()
    validate_academics(students)
    for path in OUTPUT_DIR.glob("VS-*.json"):
        path.unlink()
    for student in students:
        path = OUTPUT_DIR / f"{student['student_id']}.json"
        path.write_text(json.dumps(student, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"generated {path.relative_to(ROOT)}")
    lines = [
        f"# 가상 학생 {len(students)}명",
        "",
        "| ID | 시나리오 | 소속 | 전공 | 계열 | 소득구간 |",
        "|---|---|---|---|---|---|",
    ]
    for student in students:
        affiliation = " / ".join(value for value in (student.get("college"), student.get("department")) if value) or "미입력"
        majors = ", ".join(student.get("majors") or []) or "미입력"
        fields = ", ".join(student.get("academic_fields") or []) or "미입력"
        income = "정보 없음" if student.get("income_bracket") == 11 else f"{student.get('income_bracket')}구간"
        lines.append(f"| {student['student_id']} | {student['scenario_description']} | {affiliation} | {majors} | {fields} | {income} |")
    SUMMARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    SUMMARY_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
