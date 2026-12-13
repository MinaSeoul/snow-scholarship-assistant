"""Before/After 측정 (S7): 코치 대화·반영이 초안을 얼마나 낫게 하는지 (배포 서버)

위치: backend/scripts/workspace_before_after_eval.py
실행: python backend/scripts/workspace_before_after_eval.py [--students ABCDEF] [--out 파일.json]
학생마다
  전: 경험 목록만으로 /feedback/draft (재료가 빈약해 80자 미만이면 학생이 직접 쓴 한두 문장)
  후: 같은 전 초안을 편집기 글로 두고 코치와 3턴 대화(새 경험 X → 새 경험 Y → 「두 경험 모두 반영해 줘」) 뒤 반영된 글.
      대화 중 코치가 먼저 반영하면 그 글을 이어서 쓴다(화면과 같음)
전·후 글을 같은 점검 봇(/feedback/review)에 넣어 평가 요소 충족 수·막연한 문장 수·문항 응답을 비교한다.
5점 루브릭은 전·후를 섞어 이름을 가린 채 사람이(또는 평가자가) 따로 매긴다(이 스크립트는 글만 저장).
"""
from __future__ import annotations

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from eval_personas import PERSONAS  # noqa: E402
from workspace_routing_eval import GAP_SECONDS, post  # noqa: E402

_last = 0.0


def call(path: str, body: dict) -> dict:
    global _last
    time.sleep(max(0.0, GAP_SECONDS - (time.time() - _last)))
    res = post(path, body)
    _last = time.time()
    return res


def review(p: dict, text: str) -> dict:
    r = call("/feedback/review", {"scholarship_id": p["sid"], "essay_index": p["essay"], "draft": text})
    if "_error" in r:
        return {"error": f"{r['_error']} {str(r.get('_detail'))[:80]}"}
    st = [c["status"] for c in r.get("criteria") or []]
    return {"statuses": st, "met": sum(1 for s in st if s == "충족"), "total": len(st), "vague": len(r.get("vague") or []),
            "question_fit": (r.get("question_fit") or {}).get("status"), "chars": r["count"]["chars_with_spaces"], "credits": r.get("credits")}


def run(key: str) -> dict:
    p = PERSONAS[key]
    out = {"student": key, "label": p["label"], "credits": 0.0}
    b = call("/feedback/draft", {"scholarship_id": p["sid"], "essay_index": p["essay"], "experiences": p["experiences"]})
    base = (b.get("text") or "").strip() if "_error" not in b else ""
    out["credits"] += b.get("credits") or 0
    out["before_generated_chars"] = len(base)
    if len(base) < 80 and p["starter"]:
        base, out["before_note"] = p["starter"], "생성 초안이 80자 미만이라 학생이 직접 쓴 문장으로 대신함"
    out["before"] = base
    cur, history, actions, answers = base, [], [], []
    turns = [p["x"][0], p["y"][0], "방금 이야기한 두 경험을 모두 초안에 반영해 주세요."]
    for t in turns:
        r = call("/feedback/chat", {"scholarship_id": p["sid"], "essay_index": p["essay"], "scope": "essay", "message": t, "history": history,
                                    "experiences": p["experiences"], "current_draft": cur})
        if "_error" in r:
            actions.append(f"오류 {r['_error']}")
            break
        out["credits"] += r.get("credits") or 0
        new = ((r.get("draft") or {}).get("text") or "").strip()
        actions.append(r.get("action"))
        answers.append(r.get("answer", ""))
        if r.get("action") == "reflect" and new:
            cur = new
        history += [{"role": "user", "content": t}, {"role": "assistant", "content": r.get("answer", "")}]
    out.update(actions=actions, coach_answers=answers, after=cur, reflected=cur != base)
    print(f"[{key}] 전 {len(base)}자 → 후 {len(cur)}자 · 동작 {actions}", flush=True)
    if base:
        out["review_before"] = review(p, base)
    if cur != base:
        out["review_after"] = review(p, cur)
        out["credits"] += (out["review_before"].get("credits") or 0) + (out["review_after"].get("credits") or 0)
    for k in ("review_before", "review_after"):
        if k in out:
            rv = out[k]
            print(f"    {k}: " + (rv.get("error") or f"충족 {rv['met']}/{rv['total']} · 막연한 문장 {rv['vague']} · 문항응답 {rv['question_fit']} · {rv['chars']}자"), flush=True)
    return out


def main() -> None:
    args = sys.argv[1:]
    keys = args[args.index("--students") + 1] if "--students" in args else "ABCDEF"
    out = args[args.index("--out") + 1] if "--out" in args else None
    results = []
    for k in keys:
        results.append(run(k))
        if out:
            json.dump(results, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    both = [r for r in results if r.get("review_before") and r.get("review_after") and "error" not in r["review_before"] and "error" not in r["review_after"]]
    if both:
        print("\n=== 요약 (전·후 모두 점검된 학생 %d명) ===" % len(both))
        print("충족 평가 요소 평균: 전 %.2f → 후 %.2f" % (sum(r["review_before"]["met"] for r in both) / len(both), sum(r["review_after"]["met"] for r in both) / len(both)))
        print("막연한 문장 평균: 전 %.2f → 후 %.2f" % (sum(r["review_before"]["vague"] for r in both) / len(both), sum(r["review_after"]["vague"] for r in both) / len(both)))
    print("크레딧 약 %.0f" % sum(r["credits"] for r in results))


if __name__ == "__main__":
    main()
