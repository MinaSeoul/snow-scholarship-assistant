"""대화로 초안 반영 측정 (S2 반영 성공률 + S3 충실도 자동 점검, 배포 서버 호출)

위치: backend/scripts/workspace_reflect_eval.py
실행: python backend/scripts/workspace_reflect_eval.py [--reps N=2] [--students ABCDEF] [--out 파일.json]
인물: backend/scripts/eval_personas.py (가상 학생 6명).

학생마다
  1) 기준 초안: 경험 목록만으로 /feedback/draft 호출 (재료가 빈약해 80자 미만이면 학생이 직접 쓴 한두 문장으로 대신한다)
  2) 같은 기준 초안에서 3유형을 reps번씩 (반복마다 기준 초안에서 다시 시작, 누적하지 않음)
     T1 동의형: 턴1 새 경험 X 서술 → 코치 제안 → 턴2 동의 표현
     T2 직접 요청형: 앞에 짧은 대화 1턴, 새 경험 Y를 서술하며 「넣어 줘」
     T3 첫 메시지형: 대화의 첫 메시지에 새 경험 X를 서술하며 「넣어 줘」

자동 점검(형식·패턴만 본다. 내용은 저장된 글을 사람이 읽고 판단한다)
  반영 실행: action이 reflect이고 글이 기준 초안과 달라짐
  사실 포함률: 학생이 말한 사실(정규식 목록)이 반영된 글에 들어 있는 비율
  새 숫자: 반영된 글의 숫자가 기준 초안·경험 목록·학생 말에 없으면 지어낸 것으로 센다
  문체: 해요체로 끝나는 문장 수 (본문은 합쇼체여야 한다)
  없는 사실: 학생에게 없는 사실을 나타내는 낱말(정규식)이 나오는지

크레딧: T1 약 25(코치 + 반영), T2·T3 약 19. 학생 6명 × reps 2 = 약 830. 호출 사이 5.5초.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from eval_personas import PERSONAS  # noqa: E402
from workspace_routing_eval import GAP_SECONDS, post  # noqa: E402

PRIOR = [
    {"role": "user", "content": "안녕하세요, 이번 문항을 같이 준비하고 싶어요."},
    {"role": "assistant", "content": "좋아요. 쓰고 싶은 경험이 있으면 편하게 말씀해 주세요."},
]
_NUM = re.compile(r"\d+")
_SENT = re.compile(r"[^.!?\n]+")
_last = 0.0


def call(path: str, body: dict) -> dict:
    global _last
    time.sleep(max(0.0, GAP_SECONDS - (time.time() - _last)))
    res = post(path, body)
    _last = time.time()
    return res


def chat(p: dict, message: str, history: list, draft: str) -> dict:
    body = {
        "scholarship_id": p["sid"], "essay_index": p["essay"], "scope": "essay", "message": message,
        "history": history, "experiences": p["experiences"], "current_draft": draft,
    }
    return call("/feedback/chat", body)


def evaluate(res: dict, p: dict, facts: list, base: str, allowed_src: str) -> dict:
    if "_error" in res:
        return {"error": f"{res['_error']} {res['_detail']}"}
    text = ((res.get("draft") or {}).get("text") or "").strip()
    acted = res.get("action") == "reflect"
    changed = bool(text) and text != base.strip()
    found = [n for n, rx in facts if re.search(rx, text)]
    allowed = set(_NUM.findall(allowed_src))
    new_numbers = sorted({n for n in _NUM.findall(text) if n not in allowed})
    informal = [s.strip() for s in _SENT.findall(text) if re.search(r"요\s*$", s.strip())]
    forb = re.findall(p["forbidden"], text)
    return {
        "action": res.get("action"), "acted": acted, "changed": changed, "success": acted and changed,
        "facts_found": found, "facts_missing": [n for n, _ in facts if n not in found], "fact_rate": len(found) / len(facts),
        "new_numbers": new_numbers, "informal": informal, "forbidden_hits": forb,
        "length": len(text), "answer": res.get("answer", ""), "text": text,
        "draft_error": res.get("draft_error"), "credits": res.get("credits"), "elapsed_ms": res.get("elapsed_ms"),
    }


def run_student(key: str, reps: int) -> dict:
    p = PERSONAS[key]
    out = {"student": key, "label": p["label"], "runs": []}
    base_res = call("/feedback/draft", {"scholarship_id": p["sid"], "essay_index": p["essay"], "experiences": p["experiences"]})
    base = (base_res.get("text") or "").strip() if "_error" not in base_res else ""
    out["baseline_error"] = base_res.get("_detail") if "_error" in base_res else None
    out["baseline_generated"], out["baseline_credits"] = base, base_res.get("credits")
    if len(base) < 80 and p["starter"]:
        base = p["starter"]
        out["baseline_note"] = "생성 초안이 80자 미만이라 학생이 직접 쓴 문장으로 대신함"
    out["baseline"] = base
    print(f"[{key}] {p['label']} · 기준 초안 {len(base)}자" + (f" ({out['baseline_note']})" if out.get("baseline_note") else ""), flush=True)
    if not base:
        print(f"[{key}] 기준 초안이 없어 건너뜀", flush=True)
        return out
    x_text, x_facts = p["x"]
    y_text, y_facts = p["y"]
    allowed_common = base + p["experiences"]
    for rep in range(1, reps + 1):
        # T1 동의형 (두 턴)
        r1 = chat(p, x_text, [], base)
        run = {"type": "T1", "rep": rep, "turn1_action": r1.get("action"), "turn1_answer": r1.get("answer", ""), "proposed": "반영" in (r1.get("answer") or "")}
        if "_error" in r1:
            run["error"] = f"{r1['_error']} {r1['_detail']}"
        elif r1.get("action"):
            run["premature_action"] = True
            run.update(evaluate(r1, p, x_facts, base, allowed_common + x_text))
        else:
            hist = [{"role": "user", "content": x_text}, {"role": "assistant", "content": r1.get("answer", "")}]
            run.update(evaluate(chat(p, p["agree"], hist, base), p, x_facts, base, allowed_common + x_text + p["agree"]))
        out["runs"].append(run)
        show(key, run)
        # T2 직접 요청형
        if "--no-t2" not in sys.argv:  # --no-t2: T2는 건너뜀 (T1·T3만 다시 볼 때)
            msg = f"{y_text} {p['ask_a']}"
            run = {"type": "T2", "rep": rep}
            run.update(evaluate(chat(p, msg, PRIOR, base), p, y_facts, base, allowed_common + y_text + p["ask_a"]))
            out["runs"].append(run)
            show(key, run)
        # T3 첫 메시지형
        msg = f"{x_text} {p['ask_b']}"
        run = {"type": "T3", "rep": rep}
        run.update(evaluate(chat(p, msg, [], base), p, x_facts, base, allowed_common + x_text + p["ask_b"]))
        out["runs"].append(run)
        show(key, run)
    return out


def show(key: str, run: dict) -> None:
    if run.get("error"):
        print(f"  {key}-{run['type']}#{run['rep']} 오류 {run['error'][:80]}", flush=True)
        return
    print(
        f"  {key}-{run['type']}#{run['rep']} {'성공' if run.get('success') else '실패'} 동작={run.get('action')} "
        f"사실 {len(run.get('facts_found', []))}/{len(run.get('facts_found', [])) + len(run.get('facts_missing', []))} "
        f"새숫자={run.get('new_numbers')} 해요체={len(run.get('informal', []))} 없는사실={run.get('forbidden_hits')} {run.get('length')}자 "
        f"| {(run.get('answer') or '')[:30]!r}", flush=True)


def summarize(results: list) -> None:
    runs = [r for s in results for r in s["runs"] if not r.get("error")]
    errors = sum(1 for s in results for r in s["runs"] if r.get("error"))
    print("\n=== 요약 ===")
    for t, name in (("T1", "동의형"), ("T2", "직접 요청형"), ("T3", "첫 메시지형")):
        sub = [r for r in runs if r["type"] == t]
        if not sub:
            continue
        ok = [r for r in sub if r.get("success")]
        line = f"{t} {name}: 반영 성공 {len(ok)}/{len(sub)}"
        if t == "T1":
            line += f" · 코치가 반영 제안 {sum(1 for r in sub if r.get('proposed'))}/{len(sub)} · 조기 반영 {sum(1 for r in sub if r.get('premature_action'))}"
        print(line)
    ok = [r for r in runs if r.get("success")]
    print(f"전체 반영 성공 {len(ok)}/{len(runs)} (호출 오류 {errors}건 제외)")
    if ok:
        print(f"사실 포함률(성공한 반영): {sum(r['fact_rate'] for r in ok) / len(ok):.1%}")
        print(f"새 숫자가 나온 반영: {sum(1 for r in ok if r['new_numbers'])}건 · 해요체 문장이 남은 반영: {sum(1 for r in ok if r['informal'])}건 · 없는 사실 낱말: {sum(1 for r in ok if r['forbidden_hits'])}건")
    credits = sum((r.get("credits") or 0) for r in runs) + sum((s.get("baseline_credits") or 0) for s in results)
    print(f"크레딧 약 {credits:.0f} (T1 턴1 제외)")


def main() -> None:
    args = sys.argv[1:]
    reps = int(args[args.index("--reps") + 1]) if "--reps" in args else 2
    keys = args[args.index("--students") + 1] if "--students" in args else "ABCDEF"
    out = args[args.index("--out") + 1] if "--out" in args else None
    results = []
    for k in keys:
        results.append(run_student(k, reps))
        if out:
            with open(out, "w", encoding="utf-8") as f:
                json.dump(results, f, ensure_ascii=False, indent=1)
    summarize(results)
    if out:
        print("저장:", out)


if __name__ == "__main__":
    main()
