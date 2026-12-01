import argparse
from collections import Counter
from datetime import date
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_GOLD = ROOT / "data" / "scholarships"
DEFAULT_PREDICTED = ROOT / "data" / "staging"
REPORT_JSON = ROOT / "eval" / "reports" / "extraction_report.json"
REPORT_MD = ROOT / "eval" / "reports" / "extraction_report.md"
SOURCE_FORMATS = ROOT / "eval" / "gold" / "source_formats.json"

DATE_FIELDS = (
    ("recruit_start", "모집 시작"),
    ("deadline_school", "교내 마감"),
    ("deadline_foundation", "재단 마감"),
    ("announce_at", "발표일"),
    ("posted_at", "게시일"),
)
FORMAT_LABELS = {"text": "텍스트", "mixed": "텍스트+이미지", "image": "이미지", "unknown": "형식 모름"}
DATE_ERROR_LABELS = {
    "missing": "빠짐 (정답에 있는데 추출 안 됨)",
    "extra": "없는 날짜 (정답에 없는데 추출됨)",
    "year": "연도만 다름",
    "time": "시각만 다름",
    "swap": "교내 마감↔재단 마감 혼동",
    "earlier": "정답보다 이른 날짜 (연장 전 날짜일 수 있음)",
    "later": "정답보다 늦은 날짜",
}


def load(directory: Path) -> dict[str, dict]:
    result = {}
    for path in directory.rglob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        scholarship_id = data.get("id")
        if scholarship_id and not scholarship_id.startswith("DEMO-"):
            result[scholarship_id] = data
    return result


def load_from_git(spec: str) -> dict[str, dict]:
    commit, _, folder = spec.partition(":")
    names = subprocess.run(["git", "ls-tree", "--name-only", f"{commit}:{folder}"], cwd=ROOT,
                           capture_output=True, text=True, check=True).stdout.split()
    result = {}
    for name in names:
        if not name.endswith(".json"):
            continue
        data = json.loads(subprocess.run(["git", "show", f"{commit}:{folder}/{name}"], cwd=ROOT,
                                         capture_output=True, text=True, check=True).stdout)
        if data.get("id") and not data["id"].startswith("DEMO-"):
            result[data["id"]] = data
    return result


def normalized(value):
    if isinstance(value, list):
        return tuple(sorted(str(item).strip() for item in value))
    if isinstance(value, str):
        return " ".join(value.split())
    return value


def condition_key(condition: dict) -> tuple:
    return (
        condition.get("type"), condition.get("field"), condition.get("op"),
        normalized(condition.get("value")), bool(condition.get("judgeable")),
    )


def document_names(data: dict) -> set[str]:
    return {" ".join(str(item.get("name", "")).split()) for item in data.get("documents", []) if item.get("name")}


def score(gold: dict, predicted: dict) -> dict:
    gold_conditions = Counter(condition_key(item) for item in gold.get("conditions", []))
    predicted_conditions = Counter(condition_key(item) for item in predicted.get("conditions", []))
    condition_matches = sum((gold_conditions & predicted_conditions).values())
    gold_documents = document_names(gold)
    predicted_documents = document_names(predicted)
    document_matches = len(gold_documents & predicted_documents)
    scalar_fields = ("name", "organization", "category", "quota", "amount", "source_url")
    scalar_matches = sum(normalized(gold.get(field)) == normalized(predicted.get(field)) for field in scalar_fields)
    deadlines_match = normalized(gold.get("deadlines")) == normalized(predicted.get("deadlines"))
    return {
        "condition_matches": condition_matches,
        "gold_conditions": sum(gold_conditions.values()),
        "predicted_conditions": sum(predicted_conditions.values()),
        "document_matches": document_matches,
        "gold_documents": len(gold_documents),
        "predicted_documents": len(predicted_documents),
        "scalar_matches": scalar_matches,
        "scalar_total": len(scalar_fields),
        "deadlines_match": deadlines_match,
    }


def date_value(data: dict, field: str) -> str | None:
    if field.startswith("deadline_"):
        value = (data.get("deadlines") or {}).get(field.removeprefix("deadline_"))
    else:
        value = data.get(field)
    return str(value)[:16] if value else None


def date_error(field: str, gold: dict, predicted: dict) -> str | None:
    """정답과 추출값 비교. 일치면 "match", 둘 다 없으면 None, 아니면 오류 유형."""
    g, p = date_value(gold, field), date_value(predicted, field)
    if g is None and p is None:
        return None
    if g is None:
        return "extra"
    if p is None:
        return "missing"
    if g == p:
        return "match"
    if g[:10] == p[:10]:
        return "time"
    if g[4:] == p[4:]:
        return "year"
    if field.startswith("deadline_"):
        other = "deadline_foundation" if field == "deadline_school" else "deadline_school"
        if p == date_value(gold, other):
            return "swap"
    return "earlier" if p < g else "later"


def score_dates(gold: dict, predicted: dict) -> dict[str, str]:
    result = {}
    for field, _ in DATE_FIELDS:
        outcome = date_error(field, gold, predicted)
        if outcome:
            result[field] = outcome
    return result


def load_formats() -> dict[str, str]:
    try:
        data = json.loads(SOURCE_FORMATS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return {sid: item.get("format", "unknown") for sid, item in data.items()}


def summarize_dates(gold: dict[str, dict], predicted: dict[str, dict], ids: list[str]) -> dict:
    formats = load_formats()
    by_field = {field: Counter() for field, _ in DATE_FIELDS}
    by_format: dict[str, Counter] = {}
    errors = Counter()
    mismatches = []
    all_correct = 0
    for sid in ids:
        outcomes = score_dates(gold[sid], predicted[sid])
        fmt = formats.get(sid, "unknown")
        format_count = by_format.setdefault(fmt, Counter())
        format_count["notices"] += 1
        if all(o == "match" for o in outcomes.values()):
            all_correct += 1
            format_count["all_correct"] += 1
        for field, outcome in outcomes.items():
            matched = outcome == "match"
            by_field[field]["total"] += 1
            by_field[field]["match"] += matched
            by_field[field]["date_match"] += outcome in ("match", "time")
            format_count["total"] += 1
            format_count["match"] += matched
            if not matched:
                errors[outcome] += 1
                mismatches.append({
                    "scholarship_id": sid, "format": fmt, "field": field, "error": outcome,
                    "gold": date_value(gold[sid], field), "predicted": date_value(predicted[sid], field),
                })
    total = sum(c["total"] for c in by_field.values())
    matched = sum(c["match"] for c in by_field.values())
    return {
        "field_accuracy": ratio(matched, total),
        "date_only_accuracy": ratio(sum(c["date_match"] for c in by_field.values()), total),
        "notice_all_correct": ratio(all_correct, len(ids)),
        "fields_compared": total,
        "by_field": {field: {**counts, "accuracy": ratio(counts["match"], counts["total"])} for field, counts in by_field.items()},
        "by_format": {fmt: {**counts, "accuracy": ratio(counts["match"], counts["total"])} for fmt, counts in sorted(by_format.items())},
        "errors": dict(errors.most_common()),
        "mismatches": mismatches,
    }


def _condition_text(item: dict) -> str:
    kind = {"required": "필수", "exclude": "제외", "preferred": "우대"}.get(item.get("type"), item.get("type"))
    judge = "자동" if item.get("judgeable") else "사람 확인"
    evidence = " ".join(str(item.get("evidence", "")).split())
    evidence = evidence if len(evidence) <= 50 else evidence[:49] + "…"
    return f"[{kind}·{judge}] {item.get('field')} {item.get('op')} {item.get('value')} — “{evidence}”"


def condition_diff(gold: dict, predicted: dict) -> dict:
    gold_items = {condition_key(item): item for item in gold.get("conditions", [])}
    predicted_items = {condition_key(item): item for item in predicted.get("conditions", [])}
    gold_count = Counter(condition_key(item) for item in gold.get("conditions", []))
    predicted_count = Counter(condition_key(item) for item in predicted.get("conditions", []))
    return {
        "draft_only": [_condition_text(predicted_items[k]) for k in (predicted_count - gold_count).elements()],
        "approved_only": [_condition_text(gold_items[k]) for k in (gold_count - predicted_count).elements()],
    }


def ratio(numerator: int, denominator: int) -> float:
    return round(numerator / denominator, 4) if denominator else 0.0


def evaluate(gold_dir: Path, predicted_dir: Path, predicted_git: str | None = None) -> dict:
    gold = load(gold_dir)
    predicted = load_from_git(predicted_git) if predicted_git else load(predicted_dir)
    ids = sorted(set(gold) & set(predicted))
    items = {scholarship_id: score(gold[scholarship_id], predicted[scholarship_id]) for scholarship_id in ids}
    diffs = {sid: condition_diff(gold[sid], predicted[sid]) for sid in ids}
    diffs = {sid: d for sid, d in diffs.items() if d["draft_only"] or d["approved_only"]}
    totals = Counter()
    for item in items.values():
        totals.update({key: int(value) for key, value in item.items()})
    condition_precision = ratio(totals["condition_matches"], totals["predicted_conditions"])
    condition_recall = ratio(totals["condition_matches"], totals["gold_conditions"])
    condition_f1 = ratio(2 * condition_precision * condition_recall, condition_precision + condition_recall)
    return {
        "evaluated_at": date.today().isoformat(),
        "predicted_source": predicted_git or str(predicted_dir.relative_to(ROOT) if predicted_dir.is_relative_to(ROOT) else predicted_dir),
        "gold_count": len(gold),
        "predicted_count": len(predicted),
        "evaluated_count": len(ids),
        "missing_predictions": sorted(set(gold) - set(predicted)),
        "unknown_predictions": sorted(set(predicted) - set(gold)),
        "metrics": {
            "condition_precision": condition_precision,
            "condition_recall": condition_recall,
            "condition_f1": condition_f1,
            "document_precision": ratio(totals["document_matches"], totals["predicted_documents"]),
            "document_recall": ratio(totals["document_matches"], totals["gold_documents"]),
            "scalar_accuracy": ratio(totals["scalar_matches"], totals["scalar_total"]),
            "deadline_accuracy": ratio(totals["deadlines_match"], len(ids)),
        },
        "dates": summarize_dates(gold, predicted, ids),
        "items": items,
        "condition_diffs": diffs,
    }


def write_report(report: dict) -> None:
    REPORT_JSON.parent.mkdir(parents=True, exist_ok=True)
    REPORT_JSON.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metrics = report["metrics"]
    lines = [
        "# 공고 추출 평가 보고서", "",
        f"- 승인 정답 JSON: {report['gold_count']}건",
        f"- 추출 초안 JSON: {report['predicted_count']}건 (`{report['predicted_source']}`)",
        f"- 평가 완료: {report['evaluated_count']}건", "",
        "## 정확도", "",
        f"- 조건 Precision: {metrics['condition_precision'] * 100:.1f}%",
        f"- 조건 Recall: {metrics['condition_recall'] * 100:.1f}%",
        f"- 조건 F1: {metrics['condition_f1'] * 100:.1f}%",
        f"- 제출 서류 Precision: {metrics['document_precision'] * 100:.1f}%",
        f"- 제출 서류 Recall: {metrics['document_recall'] * 100:.1f}%",
        f"- 기본 필드 정확도: {metrics['scalar_accuracy'] * 100:.1f}%",
        f"- 마감일 정확도: {metrics['deadline_accuracy'] * 100:.1f}%", "",
    ]
    if report["evaluated_count"] == 0:
        lines.extend(["추출 초안 JSON이 없어 아직 정확도를 계산하지 않았습니다.", ""])
    else:
        lines.extend(date_report_lines(report["dates"]))
        lines.extend([
            "## 해석", "",
            "- 정답은 사람이 검수·승인한 조건표(data/scholarships)이고, 비교 대상은 같은 공고의 검수 전 추출 초안이에요.",
            "- 정답이 초안을 고쳐서 만든 것이라 '사람이 검수에서 바꾼 비율'에 가까워요. 초안과 무관하게 만든 정답보다 점수가 높게 나올 수 있어요.",
            "- 조건은 type·field·op·value·judgeable이 모두 같아야 일치로 세요. 원문 문구(evidence)·쪽수는 비교하지 않아요.",
            "",
            "## 공고별 조건 일치", "",
            "| 공고 | 일치 / 정답 | 초안 조건 수 |",
            "| --- | --- | --- |",
        ])
        for scholarship_id, item in report["items"].items():
            if item["condition_matches"] != item["gold_conditions"] or item["predicted_conditions"] != item["gold_conditions"]:
                lines.append(f"| {scholarship_id} | {item['condition_matches']} / {item['gold_conditions']} | {item['predicted_conditions']} |")
        lines.extend(["", "(모두 일치한 공고는 표에서 뺐어요.)", "", "## 검수에서 바뀐 조건", "",
                      "초안 → 승인본으로 바뀐 조건만 보여요. 원문과 대조해 승인본 쪽이 맞는지 확인하면 돼요.", ""])
        for scholarship_id, diff in report.get("condition_diffs", {}).items():
            lines.append(f"### {scholarship_id}")
            lines.extend(f"- 초안: {text}" for text in diff["draft_only"])
            lines.extend(f"- 승인본: {text}" for text in diff["approved_only"])
            lines.append("")
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def _pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def date_report_lines(dates: dict) -> list[str]:
    labels = dict(DATE_FIELDS)
    lines = [
        "## 날짜 정확도", "",
        f"- 날짜 필드 완전 일치: {_pct(dates['field_accuracy'])} ({dates['fields_compared']}개 필드)",
        f"- 날짜만 일치 (시각 차이 무시): {_pct(dates['date_only_accuracy'])}",
        f"- 공고 단위 (날짜 필드가 모두 맞은 공고): {_pct(dates['notice_all_correct'])}", "",
        "- 정답 또는 추출값 중 하나라도 날짜가 있는 필드만 셉니다. 시각까지 같아야 완전 일치예요.",
        "- 추출 초안이 날짜를 원문에서 직접 읽은 결과일 때만 AI 날짜 읽기 정확도로 볼 수 있어요. "
        "파이프라인 v1(c3d1c6a)은 공고 목록에 사람이 정리한 날짜를 넣었어요.", "",
        "### 필드별", "",
        "| 필드 | 일치 / 대상 | 정확도 | 날짜만 일치 |",
        "| --- | --- | --- | --- |",
    ]
    for field, counts in dates["by_field"].items():
        if counts.get("total"):
            lines.append(f"| {labels[field]} | {counts['match']} / {counts['total']} | {_pct(counts['accuracy'])} | {counts['date_match']} |")
    lines.extend(["", "### 원문 형식별", "",
                  "형식은 eval/classify_source_formats.py로 나눴어요 (쪽마다 글자가 있는지로 판단).", "",
                  "| 형식 | 공고 수 | 필드 일치 / 대상 | 정확도 | 날짜가 모두 맞은 공고 |",
                  "| --- | --- | --- | --- | --- |"])
    for fmt, counts in dates["by_format"].items():
        lines.append(f"| {FORMAT_LABELS.get(fmt, fmt)} | {counts['notices']} | {counts.get('match', 0)} / {counts.get('total', 0)} "
                     f"| {_pct(counts['accuracy'])} | {counts.get('all_correct', 0)} |")
    lines.extend(["", "### 오류 유형", ""])
    if dates["errors"]:
        lines.extend(f"- {DATE_ERROR_LABELS.get(kind, kind)}: {count}건" for kind, count in dates["errors"].items())
        lines.extend(["", "| 공고 | 형식 | 필드 | 오류 | 정답 | 추출 |", "| --- | --- | --- | --- | --- | --- |"])
        for m in dates["mismatches"]:
            lines.append(f"| {m['scholarship_id']} | {FORMAT_LABELS.get(m['format'], m['format'])} | {labels[m['field']]} "
                         f"| {DATE_ERROR_LABELS.get(m['error'], m['error'])} | {m['gold'] or '없음'} | {m['predicted'] or '없음'} |")
    else:
        lines.append("- 틀린 날짜가 없어요.")
    lines.append("")
    return lines


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--gold", type=Path, default=DEFAULT_GOLD)
    parser.add_argument("--predicted", type=Path, default=DEFAULT_PREDICTED)
    parser.add_argument("--predicted-git", help="git의 '커밋:폴더'에서 초안을 읽음. 예: c3d1c6a:data/staging (파이프라인 v1 초안)")
    args = parser.parse_args()
    report = evaluate(args.gold, args.predicted, args.predicted_git)
    write_report(report)
    print(json.dumps({"evaluated_count": report["evaluated_count"], "metrics": report["metrics"]}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
