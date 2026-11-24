import argparse
from collections import Counter, defaultdict
import csv
import hashlib
from datetime import date
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services.condition_links import effective_conditions
from app.services.judge import judge
from app.services.mock_portal import list_students
from app.services.scholarships import load_scholarships

EXPECTATIONS = ROOT / "eval" / "gold" / "judge_expectations.json"
REPORT_JSON = ROOT / "eval" / "reports" / "judge_report.json"
REPORT_MD = ROOT / "eval" / "reports" / "judge_report.md"
REVIEW_SHEET = ROOT / "eval" / "gold" / "judge_review.csv"
REVIEW_GUIDE = ROOT / "eval" / "reports" / "judge_review_guide.md"
ORIGINALS = "data/raw/originals"
STATUS_KO = {"eligible": "지원 가능", "needs_check": "확인 필요", "ineligible": "미충족"}
RESULT_MARK = {"met": "✓ 충족", "unmet": "✗ 미충족", "missing": "? 정보 부족", "manual": "! 직접 확인"}
REVIEW_COLUMNS = ["reviewed_status", "reviewed", "review_note", "검수자", "검수일"]
SHEET_COLUMNS = [
    "검수순서", "검수구분", "판정유형", "student_id", "학생 시나리오", "scholarship_id", "공고명", "auto_status",
    "판정 방식", "핵심 근거", "전체 판정 근거", "원문 파일", *REVIEW_COLUMNS,
]
SAMPLE_SIZE = 3
LARGE_GROUP = 50
LARGE_SAMPLE = 5
HUGE_GROUP = 300
HUGE_SAMPLE = 8
AUTO_PER_NOTICE = 2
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
        "reviewed": False,
        "student_count": len(students),
        "scholarship_count": len(scholarships),
        "expectations": current_results(),
    }
    EXPECTATIONS.parent.mkdir(parents=True, exist_ok=True)
    EXPECTATIONS.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"written {EXPECTATIONS.relative_to(ROOT)}")


def _method(reason, original, effective) -> str:
    if reason.waived:
        return "택일 판정 제외"
    linked = original.model_dump() != effective.model_dump()
    if reason.result == "manual" and reason.message.startswith("이 조건은 코드로"):
        return "사람 확인 조건"
    return "프로필(연결표)" if linked else "프로필"


def _basis_line(reason, method: str) -> str:
    mark = "− 판정 제외" if reason.waived else RESULT_MARK.get(reason.result, reason.result)
    ev = reason.evidence
    source = ""
    if ev is not None:
        quote = " ".join(ev.quote.split())
        quote = quote if len(quote) <= 60 else quote[:59] + "…"
        source = f" (근거 p.{ev.page or '?'} {ev.file or ''}: “{quote}”)"
    kind = {"exclude": "[제외]", "preferred": "[우대]"}.get(reason.type, "")
    return f"{mark} {kind}{reason.label} — {reason.message} [{method}]{source}"


def classify(result) -> str:
    counted = [r for r in result.reasons if not r.waived and r.type != "preferred"]
    if result.status == "eligible":
        kinds = []
        if any(r.waived for r in result.reasons):
            kinds.append("택일")
        return "지원 가능: " + (" + ".join(kinds) if kinds else "프로필만")
    if result.status == "ineligible":
        reason = next(r for r in counted if r.result == "unmet")
        return f"미충족: {reason.label}"
    if result.summary.auto_cleared:
        return "확인 필요: 자동 조건 모두 충족"
    if any(r.result == "missing" for r in counted):
        return "확인 필요: 정보 부족"
    if any("값을 비교하지 못했어요" in r.message for r in counted):
        return "확인 필요: 값 비교 불가"
    manual = [r for r in counted if r.result == "manual"]
    if manual and all("예외 조항" in r.message for r in manual):
        return "확인 필요: 예외 조항으로 보류"
    return "확인 필요: 사람 확인 조건"


def _sheet_row(student, scholarship, result) -> dict:
    originals, effective = scholarship.conditions, effective_conditions(scholarship)
    lines, key_lines, methods, files = [], [], Counter(), []
    for reason, original, eff in zip(result.reasons, originals, effective):
        method = _method(reason, original, eff)
        methods[method] += 1
        line = _basis_line(reason, method)
        lines.append(line)
        decisive = reason.result != "met" and not reason.waived and reason.type != "preferred"
        if decisive or method in ("프로필(연결표)", "택일 판정 제외"):
            key_lines.append(line)
        if reason.evidence and reason.evidence.file and f"{ORIGINALS}/{reason.evidence.file}" not in files:
            files.append(f"{ORIGINALS}/{reason.evidence.file}")
    summary = " · ".join(f"{name} {count}" for name, count in methods.most_common())
    return {
        "판정유형": classify(result),
        "student_id": student.student_id,
        "학생 시나리오": student.scenario_description or "",
        "scholarship_id": scholarship.id,
        "공고명": scholarship.name,
        "auto_status": result.status,
        "판정 방식": summary,
        "핵심 근거": "\n".join(key_lines) or "(모든 조건을 프로필로 충족)",
        "전체 판정 근거": "\n".join(lines),
        "원문 파일": "\n".join(files),
    }


def _spread_sample(rows: list[dict], size: int) -> list[dict]:
    order = lambda row: hashlib.md5(f"{row['student_id']}|{row['scholarship_id']}".encode()).hexdigest()
    by_notice: dict[str, list[dict]] = defaultdict(list)
    for row in sorted(rows, key=order):
        by_notice[row["scholarship_id"]].append(row)
    notices = sorted(by_notice, key=lambda nid: hashlib.md5(nid.encode()).hexdigest())
    picked: list[dict] = []
    while len(picked) < size and any(by_notice.values()):
        for nid in notices:
            if by_notice[nid] and len(picked) < size:
                picked.append(by_notice[nid].pop(0))
    return picked


def _existing_reviews() -> dict[tuple[str, str], dict]:
    if not REVIEW_SHEET.exists():
        return {}
    with REVIEW_SHEET.open(encoding="utf-8-sig", newline="") as file:
        return {(row["student_id"], row["scholarship_id"]): {c: row.get(c, "") for c in REVIEW_COLUMNS}
                for row in csv.DictReader(file)}


def write_review_sheet() -> None:
    students, scholarships = inputs()
    groups: dict[str, list[dict]] = defaultdict(list)
    for student in students:
        for scholarship in scholarships:
            result = judge(student, scholarship, student_id=student.student_id)
            row = _sheet_row(student, scholarship, result)
            groups[row["판정유형"]].append(row)

    selected: list[dict] = []
    plan: list[tuple[str, int, int, str]] = []
    def group_order(n: str):
        rank = 1 if n.endswith("자동 조건 모두 충족") else {"지원": 0, "미충": 2, "확인": 3}[n[:2]]
        return (rank, -len(groups[n]), n)

    for name in sorted(groups, key=group_order):
        rows = groups[name]
        if name.startswith("지원 가능"):
            picked, kind = sorted(rows, key=lambda r: (r["scholarship_id"], r["student_id"])), "전수"
        elif name.endswith("자동 조건 모두 충족"):
            notices = {r["scholarship_id"] for r in rows}
            picked = sorted(_spread_sample(rows, AUTO_PER_NOTICE * len(notices)),
                            key=lambda r: (r["scholarship_id"], r["student_id"]))
            kind = "자동충족"
        else:
            size = HUGE_SAMPLE if len(rows) > HUGE_GROUP else LARGE_SAMPLE if len(rows) > LARGE_GROUP else SAMPLE_SIZE
            picked, kind = _spread_sample(rows, size), "표본"
        for row in picked:
            row["검수구분"] = kind
        selected += picked
        plan.append((name, len(rows), len(picked), kind))

    covered = {row["scholarship_id"] for row in selected}
    extra = []
    for scholarship in scholarships:
        if scholarship.id in covered:
            continue
        candidates = [row for rows in groups.values() for row in rows if row["scholarship_id"] == scholarship.id]
        if candidates:
            row = _spread_sample(candidates, 1)[0]
            row["검수구분"] = "표본"
            row["판정유형"] = row["판정유형"] + " (공고 보강)"
            extra.append(row)
    if extra:
        selected += extra
        plan.append(("공고 보강: 표본에 없던 공고 1건씩", len(extra), len(extra), "표본"))

    existing = _existing_reviews()
    for index, row in enumerate(selected, start=1):
        row["검수순서"] = index
        saved = existing.get((row["student_id"], row["scholarship_id"]), {})
        for column in REVIEW_COLUMNS:
            row[column] = saved.get(column, "false" if column == "reviewed" else "")

    REVIEW_SHEET.parent.mkdir(parents=True, exist_ok=True)
    with REVIEW_SHEET.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=SHEET_COLUMNS)
        writer.writeheader()
        writer.writerows(selected)
    _write_review_guide(plan, len(selected))
    print(f"written {REVIEW_SHEET.relative_to(ROOT)} ({len(selected)}건)")


def _write_review_guide(plan, total: int) -> None:
    lines = [
        "# 판정 검수 안내", "",
        f"검수 시트: `eval/gold/judge_review.csv` (총 {total}건, 엑셀에서 열면 돼요)", "",
        "## 검수 대상", "",
        "| 판정 유형 | 전체 | 검수 | 구분 |", "| --- | --- | --- | --- |",
        *[f"| {name} | {count} | {picked} | {kind} |" for name, count, picked, kind in plan],
        "", "- 지원 가능은 학생에게 '지원해도 된다'고 안내하는 결과라 전부 원문과 대조해요. (학생 프로필로 모든 조건이 판정될 때만 나와요)",
        "- '자동 조건 모두 충족'은 화면에서 확인 필요 중 맨 앞에 보이는 사례라 공고마다 2건씩 검수해요. 프로필로 판정한 조건이 맞는지, 남은 '직접 확인' 항목이 정말 프로필로 알 수 없는지 봐요.",
        "- 미충족·확인 필요는 판정 원인 유형별로 여러 공고에 고르게 골랐어요. 유형이 같으면 판정 경로가 같아서 표본으로 확인해요.",
        "", "## 검수 방법", "",
        "1. `핵심 근거`에서 판정을 가른 조건을 보고, `원문 파일`의 PDF 해당 쪽(근거 p.N)을 열어 문구와 해석이 맞는지 확인해요.",
        "2. 판정 방식 표시",
        "   - `프로필`: 학생 프로필 값을 공고 조건과 비교",
        "   - `프로필(연결표)`: 조건 연결표(`data/condition_links.json`)로 연결하거나 비교 방식을 바로잡은 조건",
        "   - `택일 판정 제외`: 택일 조건 중 다른 조건을 충족해 판정에 반영하지 않은 조건",
        "   - `사람 확인 조건`: 학생 프로필로 판정할 수 없어 확인 필요로 남은 조건 (더 확인받아야 하는 정보)",
        "3. 맞으면 `reviewed_status`에 `auto_status`와 같은 값을, 틀리면 올바른 값을 적어요 (`eligible` / `needs_check` / `ineligible`).",
        "4. `reviewed`를 `true`로 바꾸고, 틀렸거나 애매하면 `review_note`에 이유를 적어요. `검수자`·`검수일`도 적어 주세요.",
        "5. `python eval/eval_judge.py`를 실행하면 검수 결과가 기대 판정에 반영되고 `judge_report.md`에 검수 진행률과 정확도가 나와요.",
        "", "시트를 다시 만들어도(`--write-review-sheet`) 이미 적은 검수 값은 그대로 남아요.", "",
    ]
    REVIEW_GUIDE.write_text("\n".join(lines), encoding="utf-8")


def review_progress() -> dict:
    if not REVIEW_SHEET.exists():
        return {}
    by_kind: dict[str, Counter] = defaultdict(Counter)
    with REVIEW_SHEET.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            kind = row.get("검수구분") or "기타"
            by_kind[kind]["total"] += 1
            done = row.get("reviewed", "").strip().lower() in {"true", "1", "yes", "y"} and row.get("reviewed_status", "").strip() in STATUSES
            if done:
                by_kind[kind]["reviewed"] += 1
                by_kind[kind]["correct"] += row["reviewed_status"].strip() == row.get("auto_status", "").strip()
    return {kind: dict(counts) for kind, counts in by_kind.items()}


def reviewed_expectations() -> dict[tuple[str, str], str]:
    if not REVIEW_SHEET.exists():
        return {}
    reviewed = {}
    with REVIEW_SHEET.open(encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            status = row.get("reviewed_status", "").strip()
            is_reviewed = row.get("reviewed", "").strip().lower() in {"true", "1", "yes", "y"}
            if is_reviewed and status in STATUSES:
                reviewed[(row["student_id"], row["scholarship_id"])] = status
    return reviewed


def evaluate() -> dict:
    payload = json.loads(EXPECTATIONS.read_text(encoding="utf-8"))
    expected = {(row["student_id"], row["scholarship_id"]): row["expected_status"] for row in payload["expectations"]}
    reviewed = reviewed_expectations()
    expected.update(reviewed)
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
        "expectations_reviewed": bool(expected) and len(reviewed) == len(expected),
        "reviewed_pair_count": len(reviewed),
        "review_completion_rate": round(len(reviewed) / len(expected), 4) if expected else 0,
        "student_count": len(students),
        "scholarship_count": len(scholarships),
        "pair_count": total,
        "matched": matched,
        "agreement_rate": round(matched / total, 4) if total else 0,
        "expected_status_counts": {status: expected_counts[status] for status in STATUSES},
        "actual_status_counts": {status: actual_counts[status] for status in STATUSES},
        "mismatches": mismatches,
        "stale_expectations": [{"student_id": sid, "scholarship_id": nid} for sid, nid in missing_expected],
        "review_progress": review_progress(),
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
        f"- 기대값 사람 검수: {'완료' if report['expectations_reviewed'] else '미완료'}",
        f"- 사람 검수 완료: {report['reviewed_pair_count']}건 ({report['review_completion_rate'] * 100:.1f}%)",
        "",
        "## 실제 판정 분포",
        "",
        f"- 지원 가능: {counts['eligible']}건",
        f"- 확인 필요: {counts['needs_check']}건",
        f"- 미충족: {counts['ineligible']}건",
        "",
        "## 사람 검수 (eval/gold/judge_review.csv)",
        "",
        "| 구분 | 대상 | 검수 완료 | 자동 판정이 맞은 건 |",
        "| --- | --- | --- | --- |",
        *[
            f"| {kind} | {c.get('total', 0)} | {c.get('reviewed', 0)} | "
            + (f"{c.get('correct', 0)} ({c.get('correct', 0) / c['reviewed'] * 100:.1f}%)" if c.get("reviewed") else "-") + " |"
            for kind, c in report.get("review_progress", {}).items()
        ],
        "",
        "## 해석",
        "",
        f"현재 판정 분포는 지원 가능 {counts['eligible']}건, 확인 필요 {counts['needs_check']}건, 미충족 {counts['ineligible']}건입니다.",
        "기대 판정 파일은 자동 생성된 회귀 기준선이며 Validation 정확도로 사용하기 전에 사람이 원문과 대조해 reviewed 값을 true로 바꿔야 합니다.",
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
    parser.add_argument("--write-review-sheet", action="store_true")
    args = parser.parse_args()
    if args.write_expectations:
        write_expectations()
    if args.write_review_sheet:
        write_review_sheet()
    if not EXPECTATIONS.exists():
        raise SystemExit("eval/gold/judge_expectations.json이 없습니다. --write-expectations로 먼저 생성하세요.")
    report = evaluate()
    write_report(report)
    print(json.dumps({key: report[key] for key in ("pair_count", "matched", "agreement_rate", "actual_status_counts")}, ensure_ascii=False, indent=2))
    if report["mismatches"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
