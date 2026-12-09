"""날짜 추출 결과 채점: runs/<이름>/*.json ↔ date_gold.csv

실행: python eval/date_experiment/score_dates.py <run 이름>  [--gold synthetic]
결과: runs/<이름>/score_rows.csv (항목별 비교), runs/<이름>/score_summary.md (요약)

채점 대상: 결과 파일이 있는 공고만. 날짜 종류는 recruit_start·foundation_deadline·school_deadline
(+ 정답에 발표일이 있는 공고의 announce, 참고용으로 따로 집계)
"""
import csv, json, sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = ("recruit_start", "foundation_deadline", "school_deadline")
NAMES = {"recruit_start": "모집 시작", "foundation_deadline": "재단 마감", "school_deadline": "교내 마감", "announce": "발표"}


def pick(preds, typ, gold_date=""):
    c = [p for p in preds if p.get("type") == typ]
    if not c:
        return None
    if typ == "announce" and gold_date:  # 발표는 서류·최종 등 여러 개일 수 있어 정답과 같은 것이 있으면 그것을 씀
        same = [p for p in c if p.get("date") == gold_date]
        if same:
            return same[0]
    with_date = [p for p in c if p.get("date")]
    return (with_date or c)[0]


def judge(g, p, gold_by_type):
    """→ (date_ok, time_result, error)"""
    gs = g["status"]
    pdate = (p or {}).get("date") or ""
    ptime = (p or {}).get("time") or ""
    pst = (p or {}).get("status") or ("missing" if p is None else "")
    if gs == "not_stated":
        if pdate:
            return False, "", "없는 날짜 생성"
        return True, "", ""
    if gs == "rule_filled":  # 원문에 없어 팀 규칙으로 채운 날짜: 미기재로 답해도, 그 날짜로 답해도 정답
        if not pdate or pdate == g["date"]:
            return True, "", ""
        return False, "", "날짜 오류"
    if gs == "rolling":
        return (True, "", "") if pst == "rolling" else (False, "", "수시 모집 인식 못 함")
    if gs == "non_date_text":
        if pdate and pst == "explicit":
            return False, "", "날짜 아닌 표현을 날짜로 바꿈"
        return True, "", ""
    # explicit
    if not pdate:
        return False, "", "날짜 누락" if p is not None else "출력 안 함"
    if pdate != g["date"]:
        if pdate[4:] == g["date"][4:]:
            return False, "", "연도 오류"
        others = {t: v for t, v in gold_by_type.items() if t != g["type"]}
        if pdate in others.values():
            return False, "", "종류 혼동"
        return False, "", "날짜 오류"
    gt = g["time"]
    if gt and g.get("time_optional") == "TRUE" and ptime in ("", gt):
        tr = "맞음"
    elif gt and ptime == gt:
        tr = "맞음"
    elif gt and not ptime:
        tr = "시각 누락"
    elif gt:
        tr = "시각 오류"
    elif ptime:
        tr = "없는 시각 추가"
    else:
        tr = "둘 다 없음"
    return True, tr, ("시간 오류" if tr in ("시각 누락", "시각 오류", "없는 시각 추가") else "")


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    args = sys.argv[1:]
    gold_path = HERE / "date_gold.csv"
    if "--gold" in args:  # --gold synthetic: 가상 어려운 사례 정답표
        i = args.index("--gold"); name = args[i + 1]; del args[i:i + 2]
        gold_path = HERE / "synthetic" / "synthetic_gold.csv" if name == "synthetic" else Path(name)
    run = HERE / "runs" / args[0]
    gold = list(csv.DictReader(gold_path.open(encoding="utf-8-sig")))
    preds = {}
    for f in run.glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        preds[d["id"]] = d
    rows = []
    for g in gold:
        if g["id"] not in preds:
            continue
        d = preds[g["id"]]
        plist = d.get("dates") if isinstance(d.get("dates"), list) else []
        p = pick(plist, g["type"], g["date"])
        gold_by_type = {x["type"]: x["date"] for x in gold if x["id"] == g["id"] and x["date"]}
        ok, tr, err = judge(g, p, gold_by_type)
        if "error" in d or "parse_error" in d:
            ok, tr, err = False, "", "실행·형식 실패"
        rows.append({
            "id": g["id"], "type": g["type"], "gold_status": g["status"], "gold_date": g["date"], "gold_time": g["time"],
            "pred_status": (p or {}).get("status", ""), "pred_date": (p or {}).get("date") or "",
            "pred_time": (p or {}).get("time") or "", "date_ok": "O" if ok else "X", "time_result": tr, "error": err,
            "pred_raw_text": ((p or {}).get("raw_text") or "")[:200], "pred_file": (p or {}).get("file") or "",
            "pred_page": (p or {}).get("page") or "", "gold_evidence": g["evidence_text"][:200],
        })
    if not rows:
        sys.exit("채점할 결과가 없어요")
    with (run / "score_rows.csv").open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)

    core = [r for r in rows if r["type"] in CORE]
    exp = [r for r in core if r["gold_status"] == "explicit"]
    nst = [r for r in core if r["gold_status"] == "not_stated"]
    rol = [r for r in core if r["gold_status"] in ("rolling", "non_date_text")]
    rule = [r for r in core if r["gold_status"] == "rule_filled"]
    pred_dated = [r for r in core if r["pred_date"] and r["gold_status"] in ("explicit", "not_stated")]
    timed = [r for r in exp if r["gold_time"] and r["date_ok"] == "O"]
    untimed = [r for r in exp if not r["gold_time"] and r["date_ok"] == "O"]
    ids = sorted({r["id"] for r in core})
    full = [i for i in ids if all(r["date_ok"] == "O" and not r["error"] for r in core if r["id"] == i)]

    def pct(a, b):
        return f"{a}/{b} ({a / b * 100:.0f}%)" if b else "해당 없음"

    lines = [f"# 날짜 추출 채점 — {run.name}", "",
             f"공고 {len(ids)}건 · 채점 항목 {len(core)}개 (모집 시작·재단 마감·교내 마감)", "",
             "| 지표 | 결과 | 뜻 |", "|---|---|---|",
             f"| 날짜 있는 항목 정답률 (Recall) | {pct(sum(r['date_ok']=='O' for r in exp), len(exp))} | 원문에 있는 날짜를 맞게 찾았나 |",
             f"| AI가 낸 날짜 중 맞은 비율 (Precision) | {pct(sum(r['date_ok']=='O' and r['gold_status']=='explicit' for r in pred_dated), len(pred_dated))} | 낸 날짜가 정답인가 |",
             f"| 없는 날짜 생성 | {pct(sum(r['error']=='없는 날짜 생성' for r in nst), len(nst))} | 정답이 '미기재'인데 날짜를 만들었나 (낮을수록 좋음) |",
             f"| 수시·비날짜 인식 | {pct(sum(r['date_ok']=='O' for r in rol), len(rol))} | 연중 수시 등을 날짜로 착각하지 않았나 |",
             f"| 규칙으로 채운 날짜 | {pct(sum(r['date_ok']=='O' for r in rule), len(rule))} | 원문에 없어 팀 규칙으로 채운 값. 미기재로 답해도 정답 |",
             f"| 시각 정확도 | {pct(sum(r['time_result']=='맞음' for r in timed), len(timed))} | 정답에 시각이 있을 때 맞혔나 |",
             f"| 없는 시각 추가 | {pct(sum(r['time_result']=='없는 시각 추가' for r in untimed), len(untimed))} | 시각 없는 날짜에 23:59 등을 붙였나 (낮을수록 좋음) |",
             f"| 공고 단위 전부 정답 | {pct(len(full), len(ids))} | 한 공고의 세 항목을 모두 맞혔나 |",
             "", "## 오류 유형", ""]
    errs = Counter(r["error"] for r in core if r["error"])
    lines += [f"- {k}: {v}" for k, v in errs.most_common()] or ["- 없음"]
    lines += ["", "## 틀린 항목", "", "| 공고 | 종류 | 정답 | AI | 오류 | AI 근거 문장 |", "|---|---|---|---|---|---|"]
    for r in core:
        if r["date_ok"] == "X" or r["error"]:
            gtxt = f"{r['gold_date']} {r['gold_time']}".strip() or r["gold_status"]
            ptxt = f"{r['pred_date']} {r['pred_time']}".strip() or r["pred_status"] or "-"
            lines.append(f"| {r['id']} | {NAMES[r['type']]} | {gtxt} | {ptxt} | {r['error']} | {r['pred_raw_text'][:60].replace('|', '/')} |")
    ann = [r for r in rows if r["type"] == "announce"]
    if ann:
        lines += ["", f"참고: 발표일 {pct(sum(r['date_ok']=='O' for r in ann), len(ann))} (정답이 있는 공고만)"]
    (run / "score_summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
