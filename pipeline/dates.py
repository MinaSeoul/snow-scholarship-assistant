"""공고 원문에서 날짜를 따로 읽어 오는 단계 (날짜 정확도 실험 F와 같은 코드)

- 모델에는 공고 ID·공고명·기관 + 원문만 줌. 공고 목록 CSV의 날짜는 주지 않음 (원문에서 독립적으로 읽기)
- 결과: data/extracted_dates/<ID>.json  (공고 모델·승인본과 별도. 서버는 이 폴더를 읽지 않음)
- 코드 검증: 달력에 있는 날짜인지, 시각 형식, 시작 ≤ 마감, 요일, 연도 → 이상하면 "확인 필요"로만 표시하고 고치지 않음
- 목록 대조: 공고 목록 CSV(사람이 정리한 값)와 다르면 "확인 필요"
실행은 extract_internal.py에서: 추출할 때 같이 돌고, 날짜만 다시 뽑으려면 --dates

담당: ②-A 공고 추출 파이프라인
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime
from pathlib import Path

import llm

ROOT = Path(__file__).resolve().parents[1]
DATES_DIR = ROOT / "data" / "extracted_dates"
PROMPT = (Path(__file__).resolve().parent / "prompts" / "extract_dates.md").read_text(encoding="utf-8")
CORE = ("recruit_start", "foundation_deadline", "school_deadline")
NAMES = {"recruit_start": "모집 시작", "foundation_deadline": "재단 마감", "school_deadline": "교내 마감"}
LIST_COLS = {"recruit_start": "모집 시작", "foundation_deadline": "재단 마감", "school_deadline": "교내 마감"}
MAX_TOKENS = 8000
WEEK = "월화수목금토일"


# ---------------------------------------------------------------------------- 추출
def content(row: dict, base_parts: list[dict], ref_date: date | None = None) -> list[dict]:
    """extract_internal.build_content()의 원문 조각을 그대로 쓰고, 맨 앞의 [확인된 값](날짜 포함)만 [공고]로 바꿈.
    ref_date(기준일, 기본 오늘): 회차가 여러 개일 때 아직 끝나지 않은 회차를 고르는 기준."""
    head = {"id": row["id"], "공고명": row.get("공고명", ""), "기관": row.get("기관", ""),
            "기준일": (ref_date or date.today()).isoformat()}
    return [{"type": "text", "text": "[공고]\n" + json.dumps(head, ensure_ascii=False, indent=1) + "\n\n[원문]"}, *base_parts[1:]]


def extract(row: dict, base_parts: list[dict], ref_date: date | None = None) -> tuple[dict, "llm.Reply"]:
    reply = llm.chat(content(row, base_parts, ref_date), PROMPT, max_tokens=MAX_TOKENS)
    try:
        out = llm.parse_json(reply.text)
        if not isinstance(out.get("dates"), list):
            raise ValueError("dates 목록이 없어요")
        return {"dates": out["dates"]}, reply
    except Exception as e:
        return {"dates": [], "parse_error": str(e), "_raw": reply.text}, reply


# ---------------------------------------------------------------------------- 코드 검증
def _d(s):
    try:
        return datetime.strptime(s, "%Y-%m-%d").date() if s else None
    except (TypeError, ValueError):
        return None


def _first(items, typ):
    c = [x for x in items if x.get("type") == typ]
    return next((x for x in c if x.get("date")), c[0] if c else None)


def validate(items: list[dict], today: date | None = None) -> list[str]:
    today = today or date.today()
    notes = []
    for t in CORE:
        n = sum(1 for x in items if x.get("type") == t)
        if n == 0:
            notes.append(f"[출력 없음] {NAMES[t]} 항목이 없음")
        elif n > 1:
            notes.append(f"[중복] {NAMES[t]} 항목이 {n}개")
    for x in items:
        label = NAMES.get(x.get("type"), x.get("type"))
        d, t, st, raw = x.get("date"), x.get("time"), x.get("status"), x.get("raw_text") or ""
        if d and not _d(d):
            notes.append(f"[달력에 없는 날짜] {label} {d}")
            continue
        if t and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d|24:00", str(t)):
            notes.append(f"[시각 형식] {label} {t}")
        if st == "explicit" and not d:
            notes.append(f"[상태 불일치] {label}: explicit인데 날짜 없음")
        if st == "not_stated" and d:
            notes.append(f"[상태 불일치] {label}: 미기재인데 날짜 {d}")
        dd = _d(d)
        if dd and x.get("type") != "other" and abs(dd.year - today.year) > 1:  # other에는 생년월일 기준 등이 섞여 제외
            notes.append(f"[연도 확인] {label} {d}: 올해와 2년 이상 차이")
        if dd:
            for m in re.finditer(r"(\d{1,2})\s*[.월/]\s*(\d{1,2})\s*일?\.?\s*(?:[(（]\s*([월화수목금토일])\s*[)）]|([월화수목금토일])요일)", raw):
                if int(m.group(1)) == dd.month and int(m.group(2)) == dd.day:
                    wd = m.group(3) or m.group(4)
                    if wd != WEEK[dd.weekday()]:
                        notes.append(f"[요일 불일치] {label} {d}: 원문 '{wd}', 실제 '{WEEK[dd.weekday()]}' — 날짜나 요일 중 하나가 원문 오기일 수 있음")
    rs, fd, sd = (_d((_first(items, t) or {}).get("date")) for t in CORE)
    if rs and fd and rs > fd:
        notes.append(f"[순서] 모집 시작 {rs}이 재단 마감 {fd}보다 늦음")
    if rs and sd and rs > sd:
        notes.append(f"[순서] 모집 시작 {rs}이 교내 마감 {sd}보다 늦음")
    if sd and fd and sd > fd:
        notes.append(f"[순서] 교내 마감 {sd}이 재단 마감 {fd}보다 늦음")
    return notes


# ---------------------------------------------------------------------------- 목록(CSV) 대조
def _parse_list(raw: str) -> tuple[str, str]:
    m = re.match(r"^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?$", (raw or "").strip())
    return (m.group(1), m.group(2).zfill(5) if m.group(2) else "") if m else ("", "")


def compare_with_list(row: dict, items: list[dict]) -> list[str]:
    """사람이 정리한 공고 목록 값과 다르면 확인 필요. 어느 쪽이 맞는지는 판단하지 않음."""
    notes = []
    rolling = (row.get("연중수시모집") or "").strip().upper() == "TRUE"
    for t, col in LIST_COLS.items():
        raw = (row.get(col) or "").strip()
        ld, lt = _parse_list(raw)
        x = _first(items, t) or {}
        ad, at, st = x.get("date") or "", x.get("time") or "", x.get("status") or ""
        src = f" (원문: {x.get('file')} p.{x.get('page')})" if x.get("file") else ""
        if t == "foundation_deadline" and rolling != (st == "rolling"):
            notes.append(f"[수시 여부] 목록 연중수시 {'예' if rolling else '아니오'} / AI {'수시' if st == 'rolling' else st or '없음'}{src}")
        if raw and not ld:
            if ad:
                notes.append(f"[{NAMES[t]}] 목록 '{raw}'(날짜 아님) / AI {ad}{src}")
            continue
        if ld and not ad:
            notes.append(f"[{NAMES[t]}] 목록 {ld} / AI 원문에서 못 찾음({st or '없음'}) — 목록 값을 규칙으로 채웠는지 확인")
        elif ad and not ld:
            notes.append(f"[{NAMES[t]}] 목록에 없음 / AI {ad} {at}".rstrip() + src)
        elif ad and ld and ad != ld:
            notes.append(f"[{NAMES[t]}] 목록 {ld} / AI {ad} — 날짜 다름{src}")
        elif ad and ld and at != lt:
            if lt and not at:
                notes.append(f"[{NAMES[t]} 시각] 목록 {lt} / AI 시각 없음 — 원문에 시각이 있는지 확인{src}")
            elif at and not lt:
                notes.append(f"[{NAMES[t]} 시각] 목록 시각 없음 / AI {at}{src}")
            else:
                notes.append(f"[{NAMES[t]} 시각] 목록 {lt} / AI {at}{src}")
    return notes


# ---------------------------------------------------------------------------- 저장·체크리스트
def save(sid: str, row: dict, data: dict, reply, usd: float | None) -> dict:
    items = data.get("dates") or []
    val = validate(items) if not data.get("parse_error") else [f"[실행 실패] 모델 답을 읽지 못함: {data['parse_error']}"]
    cmp_ = compare_with_list(row, items) if items else []
    rec = {"id": sid, "extracted_at": datetime.now().isoformat(timespec="seconds"), "model": reply.model,
           "usage": reply.usage, "usd": round(usd, 4) if usd is not None else None,
           "review_needed": bool(val or cmp_), "validation": val, "list_compare": cmp_, **data}
    DATES_DIR.mkdir(parents=True, exist_ok=True)
    (DATES_DIR / f"{sid}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return rec


def check_lines(rec: dict | None) -> list[str]:
    if rec is None:
        return ["", "## 날짜 (원문에서 따로 읽은 값)", "- 날짜 추출을 하지 못함 — `--dates`로 다시 실행"]
    lines = ["", "## 날짜 (원문에서 따로 읽은 값)", f"- 결과 파일: data/extracted_dates/{rec['id']}.json", ""]
    for x in rec.get("dates") or []:
        if x.get("type") in CORE:
            v = " ".join(filter(None, [x.get("date"), x.get("time")])) or "-"
            lines.append(f"- {NAMES[x['type']]}: {v} ({x.get('status')}) — \"{(x.get('raw_text') or '')[:60]}\" {x.get('file') or ''} p.{x.get('page') or '-'}")
    lines += ["", "### 코드 검증", *(f"- {n}" for n in rec.get("validation") or ["이상 없음"]),
              "", "### 공고 목록과 대조", *(f"- {n}" for n in rec.get("list_compare") or ["목록 값과 같음"])]
    return lines
