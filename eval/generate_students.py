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
    "scholarship_history": [], "demo_only": True,
}

PROGRAM_LENGTH_YEARS = {"약학부": 6}

INSEOK = {"scholarship_name": "2026학년도 하반기 인석장학금 장학생 선발 안내", "scholarship_id": "EX-2026-024", "benefit_type": "등록금", "semester": "2026-2", "amount": 2000000, "currently_receiving": True}
DAJANYEO = {"scholarship_name": "다자녀가구 등록금 지원", "scholarship_id": "EX-2026-008", "benefit_type": "등록금", "semester": "2026-2", "amount": 1000000, "currently_receiving": True}

SCENARIOS = [
    # 13명의 결과가 다양하게 갈리도록 설계 (사람 확인 조건은 빼고, 프로필로 판정되는 조건만 기준)
    # 세 학생(VS-0001~0003)은 각각 지원 가능(자동 판정 조건 모두 충족)·확인 필요·지원 불가가 가장 많이 나오는 대표 학생
    ("자동 판정 조건을 가장 많이 충족하는 경제학부 2학년 학생 (지원 가능 대표)", {"majors": ["경제학부"], "special_status": ["기초생활수급", "다자녀"]}),
    ("학적·이수 학점·특수 자격 정보가 넘어오지 않은 화공생명공학부 학생 (확인 필요 대표)", {"majors": ["화공생명공학부"], "degree": None, "enrollment_status": None, "current_year": None, "current_semester": None, "completed_semesters": None, "prev_semester_credits": None, "special_status": None}),
    ("휴학 중인 대학원 신입생 (지원 불가 대표)", {"degree": "대학원", "enrollment_status": "휴학", "current_year": 1, "current_semester": 1, "completed_semesters": 0, "prev_semester_credits": 0.0, "majors": ["한국어문학부"]}),
    ("성적이 보통인 경제학부 2학년 재학생", {"majors": ["경제학부"], "gpa_prev": 3.2, "gpa_total": 3.3}),
    ("직전 학기 이수 학점·특수 자격이 미입력된 화학과 학생", {"majors": ["화학과"], "prev_semester_credits": None, "special_status": None}),
    ("강원 고성군에 사는 가족자원경영학과 다자녀 가구 학생", {"majors": ["가족자원경영학과"], "hometown_region": "강원특별자치도 고성군", "residence_region": "강원특별자치도 고성군", "special_status": ["다자녀"], "income_bracket": 6, "scholarship_history": [INSEOK, DAJANYEO]}),
    ("소득구간이 미입력된 재학생", {"income_bracket": 11, "scholarship_history": [INSEOK]}),
    ("소득구간과 성적이 미입력된 재학생", {"income_bracket": 11, "gpa_prev": None, "gpa_total": None}),
    ("성적과 이수 학점이 아직 없는 인공지능공학부 1학년 1학기 신입생", {"majors": ["인공지능공학부"], "current_year": 1, "current_semester": 1, "completed_semesters": 0, "gpa_prev": None, "gpa_total": None, "prev_semester_credits": None}),
    ("베트남 국적의 부모모두외국인전형 학생", {"majors": ["중어중문학부"], "admission_type": "부모모두외국인전형", "nationality": "베트남", "scholarship_history": [INSEOK]}),
    ("법학부 4학년 졸업학기 학생", {"majors": ["법학부"], "current_year": 4, "current_semester": 8, "completed_semesters": 7, "is_graduating_semester": True}),
    ("휴학 중인 역사문화학과 학생", {"majors": ["역사문화학과"], "enrollment_status": "휴학"}),
    # 교내장학 대전제(정규학기 8학기 이내, 장학금 지급에 관한 내규 제2조)를 보여 주는 학생. 다른 조건은 보통 이상이라
    # 교내 공고에서는 대전제 때문에만 미충족이 되고, 외부 공고는 공고 조건대로 판정된다
    ("수업연한(8학기)을 넘겨 9학기에 다니는 경영학부 학생 (교내장학 대전제 미충족 대표)", {"majors": ["경영학부"], "current_year": 4, "current_semester": 9, "completed_semesters": 8, "gpa_prev": 3.6, "gpa_total": 3.5, "income_bracket": 4, "hometown_region": "경기도", "volunteer_hours": 30.0, "activities": ["교내 동아리"]}),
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


def add_gpa_43(student: dict) -> None:
    """4.3 만점 평점(포털이 함께 주는 값). 가상 데이터라 4.5 만점 값을 비례로 바꿔 넣는다 (실제 학교 환산표 아님)."""
    for field in ("gpa_prev", "gpa_total"):
        value = student.get(field)
        student[f"{field}_43"] = None if value is None else round(value * 4.3 / 4.5, 2)


def build_students() -> list[dict]:
    catalog = load_catalog()
    students = []
    for index, (description, overrides) in enumerate(SCENARIOS, start=1):
        student = deepcopy(BASE_STUDENT)
        student.update(overrides)
        student.update(student_id=f"VS-{index:04d}", display_name=f"가상 학생 {index:02d}", scenario_description=description)
        fill_affiliation(student, catalog)
        add_gpa_43(student)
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
