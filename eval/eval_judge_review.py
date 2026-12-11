from __future__ import annotations

from collections import Counter
from datetime import date
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.models import Condition
from app.services.condition_links import effective_conditions
from app.services.judge import FIELD_LABELS, judge
from app.services.mock_portal import list_students
from app.services.prerequisites import SOURCE_PREFIX
from app.services.scholarships import load_scholarships


REPORT = ROOT / "eval" / "reports" / "judge_review.md"
TYPE_LABELS = {"required": "필수", "exclude": "제외", "preferred": "우대"}
STATUS_LABELS = {"eligible": "지원 가능", "needs_check": "확인 필요", "ineligible": "미충족"}
OP_LABELS = {">=": "이상", "<=": "이하", "==": "일치", "in": "중 하나", "not_in": "제외", "bool": "여부"}
PROFILE_FIELDS = (
    "degree", "enrollment_status", "current_year", "current_semester", "completed_semesters",
    "college", "department", "majors", "academic_fields", "gpa_prev", "gpa_total", "gpa_prev_43", "gpa_total_43",
    "prev_semester_credits", "is_graduating_semester", "admission_type", "program_length_years",
    "income_bracket", "nationality", "hometown_region", "residence_region", "housing_type",
    "special_status", "employed", "volunteer_hours", "activities",
)


def md(value: object) -> str:
    return " ".join(str(value).split()).replace("|", "\\|")


def value_text(value: object) -> str:
    if value is None:
        return "정보 없음"
    if isinstance(value, list):
        return ", ".join(map(str, value)) if value else "해당 없음"
    if isinstance(value, bool):
        return "예" if value else "아니요"
    return str(value)


def condition_rule(condition: Condition) -> str:
    if condition.field == "other":
        value = condition.value
        if value is None or isinstance(value, (int, float, bool)):
            if isinstance(value, (int, float)):
                operator = OP_LABELS.get(condition.op, condition.op)
                if condition.unit == "세":
                    criterion = f"{value}세 {operator}"
                elif condition.unit:
                    criterion = f"{condition.unit} {value} {operator}"
                else:
                    criterion = f"{value} {operator}"
                value = f"{condition.evidence} (판정 기준: {criterion})"
            else:
                value = condition.evidence
        return md(value)
    if condition.evidence == "지원 제외: 9학기 진학자 및 부분 등록자" and condition.field == "current_semester":
        return "9학기 진학 예정자 (현재 8학기는 기준 시점에 따라 ?로 유지)"
    field = FIELD_LABELS.get(condition.field, condition.field)
    if condition.op == "manual":
        return md(f"{field}: {value_text(condition.value)}")
    unit = f" {condition.unit}" if condition.unit else ""
    return md(f"{field} {value_text(condition.value)}{unit} {OP_LABELS.get(condition.op, condition.op)}")


def profile_text(student) -> str:
    parts = []
    for field in PROFILE_FIELDS:
        label = FIELD_LABELS.get(field, field)
        parts.append(f"{label}: {value_text(getattr(student, field, None))}")
    return md("<br>".join(parts))


def mark(reason) -> str:
    if reason.waived:
        return "—"
    return {"met": "O", "unmet": "X", "missing": "?", "manual": "?"}[reason.result]


def split_prerequisites(reasons) -> tuple[list, list]:
    pre = [r for r in reasons if r.evidence and (r.evidence.source_id or "").startswith(SOURCE_PREFIX)]
    return pre, [r for r in reasons if r not in pre]


def build_report() -> str:
    students = list_students()
    scholarships = [item for item in load_scholarships().items if not item.id.startswith("DEMO-")]
    lines = [
        "# 실제 공고 판정 검토표",
        "",
        f"- 생성일: {date.today().isoformat()}",
        f"- 가상 학생 {len(students)}명 · 실제 공고 {len(scholarships)}건 · 판정 {len(students) * len(scholarships)}건",
        "- O: 조건 충족 · X: 조건 미충족 · ?: 정보 부족 또는 직접 확인 · —: 택일 조건으로 판정에서 제외",
        "- 제외 조건의 O는 제외 대상이 아님, X는 제외 대상에 해당함을 뜻합니다.",
        "- P: 교내 공고에 공통으로 붙는 대전제(장학금 지급에 관한 내규 제2조, 정규학기 재학). O는 대전제에 걸리지 않음",
        "- 최종 판정: X가 있으면 미충족, X 없이 ?가 있으면 확인 필요, 모두 O이면 지원 가능입니다. 우대 조건은 최종 판정에 반영하지 않습니다.",
        "",
        "## 가상 학생 프로필",
        "",
        "| 학생 | 시나리오 | 프로필 |",
        "| --- | --- | --- |",
    ]
    for student in students:
        lines.append(f"| {student.student_id} | {md(student.scenario_description or student.display_name)} | {profile_text(student)} |")

    for scholarship in scholarships:
        conditions = effective_conditions(scholarship)
        results = [judge(student, scholarship, student_id=student.student_id) for student in students]
        counts = Counter(result.status for result in results)
        lines.extend([
            "",
            f"## {md(scholarship.id)} · {md(scholarship.name)}",
            "",
            f"기관: {md(scholarship.organization)} · 지원 가능 {counts['eligible']}명 · 확인 필요 {counts['needs_check']}명 · 미충족 {counts['ineligible']}명",
            "",
            "### 충족 조건",
            "",
            "| 번호 | 유형 | 판정 방식 | 기준 |",
            "| --- | --- | --- | --- |",
        ])
        split = [split_prerequisites(result.reasons) for result in results]
        prerequisite = next((pre[0] for pre, _ in split if pre), None)
        if prerequisite is not None:
            lines.append(f"| P | 대전제 | 자동 | {md(prerequisite.label.replace(' (대전제)', ''))} (현재 학기 {prerequisite.required}학기 이하) |")
        for index, condition in enumerate(conditions, 1):
            method = "자동" if condition.judgeable and condition.op != "manual" else "직접 확인"
            lines.append(f"| C{index} | {TYPE_LABELS[condition.type]} | {method} | {condition_rule(condition)} |")
        if not conditions and prerequisite is None:
            lines.append("| - | - | - | 적용 조건 없음 |")

        headers = (["P"] if prerequisite is not None else []) + [f"C{i}" for i in range(1, len(conditions) + 1)]
        lines.extend([
            "",
            "### 학생별 충족 여부",
            "",
            "| 학생 | " + " | ".join(headers + ["최종 판정"]) + " |",
            "| --- | " + " | ".join(["---"] * (len(headers) + 1)) + " |",
        ])
        for student, result, (pre, rest) in zip(students, results, split):
            marks = [mark(reason) for reason in rest]
            if prerequisite is not None:
                marks.insert(0, mark(pre[0]) if pre else "O")
            lines.append(f"| {student.student_id} | " + " | ".join(marks + [STATUS_LABELS[result.status]]) + " |")

    return "\n".join(lines) + "\n"


def main() -> None:
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(build_report(), encoding="utf-8")
    print(f"written {REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
