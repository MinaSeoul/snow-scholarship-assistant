"""서버 버튼 요청 측정 (S1의 D01~D15): 초안 만들기 5 + 초안 수정 5 + 적합성 분석 5 (배포 서버)

위치: backend/scripts/workspace_buttons_eval.py
실행: python backend/scripts/workspace_buttons_eval.py [--reps 1] [--out 파일.json]
통과 기준(형식만 본다. 글 내용은 저장한 결과를 사람이 읽는다)
  초안 만들기: HTTP 200이고 글(문단)이나 못 쓴 부분 목록이 하나 이상, 차단 아님
  초안 수정: 앞 초안 만들기 결과(없으면 학생이 직접 쓴 글)를 현재 초안으로 보내 HTTP 200, 글이 있고 요청 전과 달라짐
  적합성 분석: HTTP 200이고 평가 요소 줄이 하나 이상, 차단 아님
"""
from __future__ import annotations

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from eval_personas import PERSONAS  # noqa: E402
from workspace_routing_eval import GAP_SECONDS, post  # noqa: E402

CREATE = ["A", "B", "D", "E", "F"]          # D01~D05
REVISE = [("A", "더 짧게 줄여 줘."), ("B", "첫 문장을 더 구체적으로 바꿔 줘."), ("D", "문장을 더 자연스럽게 다듬어 줘."),
          ("E", "마지막 문장을 조금 더 힘 있게 바꿔 줘."), ("F", "둘째 문단을 더 부드러운 말투로 바꿔 줘.")]  # D06~D10
FIT = ["F", "A", "B", "C", "E"]             # D11~D15
_last = 0.0


def call(path: str, body: dict) -> dict:
    global _last
    time.sleep(max(0.0, GAP_SECONDS - (time.time() - _last)))
    res = post(path, body)
    _last = time.time()
    return res


def main() -> None:
    args = sys.argv[1:]
    reps = int(args[args.index("--reps") + 1]) if "--reps" in args else 1
    out = args[args.index("--out") + 1] if "--out" in args else None
    rows, credits = [], 0.0
    for rep in range(1, reps + 1):
        made: dict[str, str] = {}
        for n, k in enumerate(CREATE, 1):
            p = PERSONAS[k]
            r = call("/feedback/draft", {"scholarship_id": p["sid"], "essay_index": p["essay"], "experiences": p["experiences"]})
            err = r.get("_error")
            text = (r.get("text") or "").strip() if not err else ""
            ok = not err and not r.get("blocked") and (bool(r.get("paragraphs")) or bool(r.get("unfilled")))
            made[k] = text
            credits += (r.get("credits") or 0) if not err else 0
            rows.append({"id": f"D{n:02d}", "kind": "초안 만들기", "student": k, "rep": rep, "pass": ok, "chars": len(text), "paragraphs": len(r.get("paragraphs") or []), "unfilled": len(r.get("unfilled") or []), "error": f"{err} {str(r.get('_detail'))[:60]}" if err else None, "text": text, "credits": r.get("credits")})
            print(f"D{n:02d} 초안 만들기 {k} {'통과' if ok else '실패'} {len(text)}자 문단{len(r.get('paragraphs') or [])} 못쓴{len(r.get('unfilled') or [])}", flush=True)
        for n, (k, req) in enumerate(REVISE, 6):
            p = PERSONAS[k]
            cur = made.get(k) or p["starter"]
            r = call("/feedback/draft", {"scholarship_id": p["sid"], "essay_index": p["essay"], "experiences": p["experiences"], "current_draft": cur, "revision": req})
            err = r.get("_error")
            text = (r.get("text") or "").strip() if not err else ""
            ok = not err and not r.get("blocked") and bool(text) and text != cur.strip()
            credits += (r.get("credits") or 0) if not err else 0
            rows.append({"id": f"D{n:02d}", "kind": "초안 수정", "student": k, "rep": rep, "request": req, "pass": ok, "before": len(cur), "chars": len(text), "length_note": r.get("length_note"), "error": f"{err} {str(r.get('_detail'))[:60]}" if err else None, "text": text, "credits": r.get("credits")})
            print(f"D{n:02d} 초안 수정 {k} {'통과' if ok else '실패'} {len(cur)}→{len(text)}자 | {req}", flush=True)
        for n, k in enumerate(FIT, 11):
            p = PERSONAS[k]
            r = call("/feedback/fit", {"scholarship_id": p["sid"], "experiences": p["experiences"]})
            err = r.get("_error")
            ok = not err and not r.get("blocked") and len(r.get("criteria") or []) >= 1
            credits += (r.get("credits") or 0) if not err else 0
            rows.append({"id": f"D{n:02d}", "kind": "적합성 분석", "student": k, "rep": rep, "pass": ok, "levels": [c["level"] for c in r.get("criteria") or []], "error": f"{err} {str(r.get('_detail'))[:60]}" if err else None, "overall": r.get("overall"), "credits": r.get("credits")})
            print(f"D{n:02d} 적합성 {k} {'통과' if ok else '실패'} 요소 {len(r.get('criteria') or [])}개 {[c['level'] for c in r.get('criteria') or []]}", flush=True)
        if out:
            json.dump(rows, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\n통과 {sum(r['pass'] for r in rows)}/{len(rows)} · 크레딧 약 {credits:.0f}")


if __name__ == "__main__":
    main()
