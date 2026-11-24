import argparse
from collections import Counter, defaultdict
from datetime import date
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.judge import judge
from app.services.mock_portal import list_students
from app.services.scholarships import load_scholarships

EXPECTATIONS = ROOT / "eval" / "gold" / "judge_expectations.json"
REPORT_JSON = ROOT / "eval" / "reports" / "judge_report.json"
REPORT_MD = ROOT / "eval" / "reports" / "judge_report.md"
STATUSES = ("eligible", "needs_check", "ineligible")


def inputs():
    students = list_students()
    scholarships = [item for item in load_scholarships().items if not item.id.startswith("DEMO-")]
    return students, scholarships


def current_results() -> list[dict]:
    students, scholarships = inputs()
    rows = []
    for student in students:
        for scholarship in scholarships:
            result = judge(student, scholarship, student_id=student.student_id)
            rows.append({
                "student_id": student.student_id,
                "scholarship_id": scholarship.id,
                "expected_status": result.status,
            })
    return rows


def write_expectations() -> None:
    students, scholarships = inputs()
    payload = {
        "generated_at": date.today().isoformat(),
        "student_count": len(students),
        "scholarship_count": len(scholarships),
        "expectations": current_results(),
    }
    EXPECTATIONS.parent.mkdir(parents=True, exist_ok=True)
    EXPECTATIONS.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"written {EXPECTATIONS.relative_to(ROOT)}")


def evaluate() -> dict:
    payload = json.loads(EXPECTATIONS.read_text(encoding="utf-8"))
    expected = {(row["student_id"], row["scholarship_id"]): row["expected_status"] for row in payload["expectations"]}
    students, scholarships = inputs()
    actual_counts = Counter()
    expected_counts = Counter(expected.values())
    scholarship_counts = defaultdict(Counter)
    mismatches = []
    matched = 0

    for student in students:
        for scholarship in scholarships:
            result = judge(student, scholarship, student_id=student.student_id)
            key = (student.student_id, scholarship.id)
            expected_status = expected.get(key)
            actual_counts[result.status] += 1
            scholarship_counts[scholarship.id][result.status] += 1
            if expected_status == result.status:
                matched += 1
            else:
                mismatches.append({
                    "student_id": student.student_id,
                    "scholarship_id": scholarship.id,
                    "expected": expected_status,
                    "actual": result.status,
                })

    total = len(students) * len(scholarships)
    missing_expected = sorted(set(expected) - {(s.student_id, n.id) for s in students for n in scholarships})
    report = {
        "evaluated_at": date.today().isoformat(),
        "student_count": len(students),
        "scholarship_count": len(scholarships),
        "pair_count": total,
        "matched": matched,
        "agreement_rate": round(matched / total, 4) if total else 0,
        "expected_status_counts": {status: expected_counts[status] for status in STATUSES},
        "actual_status_counts": {status: actual_counts[status] for status in STATUSES},
        "mismatches": mismatches,
        "stale_expectations": [{"student_id": sid, "scholarship_id": nid} for sid, nid in missing_expected],
        "scholarship_status_counts": {
            scholarship_id: {status: counts[status] for status in STATUSES}
            for scholarship_id, counts in sorted(scholarship_counts.items())
        },
    }
    return report


def write_report(report: dict) -> None:
    REPORT_JSON.parent.mkdir(parents=True, exist_ok=True)
    REPORT_JSON.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    counts = report["actual_status_counts"]
    lines = [
        "# 판정 평가 보고서",
        "",
        f"- 가상 학생: {report['student_count']}명",
        f"- 실제 공고: {report['scholarship_count']}건",
        f"- 평가 조합: {report['pair_count']}건",
        f"- 기대 판정 일치율: {report['agreement_rate'] * 100:.1f}%",
        "",
        "## 실제 판정 분포",
        "",
        f"- 지원 가능: {counts['eligible']}건",
        f"- 확인 필요: {counts['needs_check']}건",
        f"- 미충족: {counts['ineligible']}건",
        "",
        "## 해석",
        "",
        f"현재 판정 분포는 지원 가능 {counts['eligible']}건, 확인 필요 {counts['needs_check']}건, 미충족 {counts['ineligible']}건입니다.",
        "기대 판정 파일은 코드가 낸 판정을 저장한 회귀 기준선이에요. 일치율은 코드를 바꿨을 때 판정이 의도치 않게 달라졌는지 확인하는 값이고, 판정 정확도가 아니에요.",
        "",
        "## 불일치",
        "",
        f"- {len(report['mismatches'])}건",
    ]
    REPORT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"written {REPORT_JSON.relative_to(ROOT)}")
    print(f"written {REPORT_MD.relative_to(ROOT)}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--write-expectations", action="store_true")
    args = parser.parse_args()
    if args.write_expectations:
        write_expectations()
    if not EXPECTATIONS.exists():
        raise SystemExit("eval/gold/judge_expectations.json이 없습니다. --write-expectations로 먼저 생성하세요.")
    report = evaluate()
    write_report(report)
    print(json.dumps({key: report[key] for key in ("pair_count", "matched", "agreement_rate", "actual_status_counts")}, ensure_ascii=False, indent=2))
    if report["mismatches"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
