"""공고 원문(PDF) + 공고 목록 CSV → 조건표 JSON 초안 (data/staging/) → 검수 → 승인 (data/scholarships/)

입력
  data/raw/notice_list_20261101.csv   공고 목록 (Git에 올림). 사람이 정리한 값은 여기서 그대로 가져와요
  data/raw/originals/<ID>_*.pdf       원문 (Git에 안 올림, 드라이브로 공유)

사용법 (레포 루트에서)
  python pipeline/extract_internal.py --estimate EX-2026-024     예상 토큰·비용만 계산 (모델 호출 없음)
  python pipeline/extract_internal.py EX-2026-024 IN-2026-001    추출 → data/staging/<ID>.json + <ID>.check.md
  python pipeline/extract_internal.py --all                      목록 전체 추출 (이미 staging/scholarships에 있으면 건너뜀)
  python pipeline/extract_internal.py --check EX-2026-024        검수하며 고친 초안을 다시 검사
  python pipeline/extract_internal.py --dates --all              날짜만 원문에서 다시 읽기 → data/extracted_dates/<ID>.json
  python pipeline/extract_internal.py --approve EX-2026-024 --reviewer 유은서
                                                                 승인 → data/scholarships/<source>/<ID>.json

흐름: 원문 쪽별 글자 추출([파일 p.쪽] 표시, 글자가 거의 없는 쪽은 이미지로) → Gateway 모델이 조건 추출
     → CSV 값과 합치기 → models.Scholarship 검사 → 근거 문구 원문 대조 → 초안·체크리스트 저장

담당: ②-A 공고 추출 파이프라인
"""
from __future__ import annotations

import argparse
import base64
import csv
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import dates  # noqa: E402
import llm  # noqa: E402

LIST_CSV = ROOT / "data" / "raw" / "notice_list_20261101.csv"
ORIGINALS = ROOT / "data" / "raw" / "originals"
STAGING = ROOT / "data" / "staging"
APPROVED = ROOT / "data" / "scholarships"
LOG = ROOT / "pipeline" / "out" / "extract_log.jsonl"
PROMPT = (Path(__file__).resolve().parent / "prompts" / "extract_scholarship.md").read_text(encoding="utf-8")

IMAGE_PAGE_MIN_CHARS = 50   # 공백 뺀 글자가 이보다 적으면 이미지 쪽으로 보고 그림을 보냄
IMAGE_AREA_RATIO = 0.3      # 글자가 있어도 쪽 면적의 30% 넘게 이미지(포스터·카드뉴스 등)면 그림도 같이 보냄
IMAGE_DPI = 150
BROKEN_LINE_RATIO = 0.45    # 2글자 이하 짧은 줄이 이 비율 넘게 많으면 글자 정보가 조각난 쪽(HWP 변환 등)으로 보고 그림도 같이 보냄
BROKEN_MIN_LINES = 20
FORM_KINDS = {"application_form": ("신청서", False), "essay_form": ("자기소개서 양식", True),
              "recommendation_form": ("추천서 양식", False)}
SPECIAL = {"다자녀", "국가보훈", "장애", "다문화", "한부모가족", "기초생활수급", "차상위"}
OPS = {">=", "<=", "==", "in", "not_in", "bool", "manual"}
METHODS = {"online", "email", "visit", "foundation_site"}


# ---------------------------------------------------------------------------- 입력
def load_list() -> dict[str, dict]:
    with LIST_CSV.open(encoding="utf-8-sig", newline="") as f:
        return {r["id"]: r for r in csv.DictReader(f) if r.get("id")}


def files_for(row: dict) -> list[str]:
    names = [a.strip() for a in row.get("attachments", "").split(",") if a.strip()]
    missing = [n for n in names if not (ORIGINALS / n).exists()]
    if missing:
        raise FileNotFoundError(f"원문 파일이 없어요 → {missing} (data/raw/originals/ 확인)")
    return names


def kind_of(fname: str) -> str:
    stem = Path(fname).stem.split("_", 1)[1] if "_" in Path(fname).stem else Path(fname).stem
    stem = re.sub(r"_\d+$", "", stem)
    return stem  # notice / notice_internal / guide / application_form / essay_form / recommendation_form


def is_broken_text(text: str) -> bool:
    """글자 정보가 조각난 쪽인지. 예: EX-2026-009 p.2는 화면엔 '11. 27.(금) 18:00'이 보이지만 글자 추출에선 시각이 사라짐."""
    lines = [ln for ln in (x.replace(" ", "") for x in text.splitlines()) if ln]
    if len(lines) < BROKEN_MIN_LINES:
        return False
    return sum(len(ln) <= 2 for ln in lines) / len(lines) >= BROKEN_LINE_RATIO


def read_pages(fname: str) -> list[dict]:
    """[{page, text, image(b64 or None)}]"""
    try:
        import pymupdf
    except ImportError:  # 예전 이름
        import fitz as pymupdf
    pages = []
    with pymupdf.open(ORIGINALS / fname) as doc:
        for i, pg in enumerate(doc, start=1):
            text = pg.get_text()
            area = pg.rect.width * pg.rect.height or 1
            img_area = sum(max(0, b[2] - b[0]) * max(0, b[3] - b[1]) for b in (i["bbox"] for i in pg.get_image_info()))
            img = None
            broken = is_broken_text(text)
            if len("".join(text.split())) < IMAGE_PAGE_MIN_CHARS or img_area / area > IMAGE_AREA_RATIO or broken:
                img = base64.b64encode(pg.get_pixmap(dpi=IMAGE_DPI).tobytes("png")).decode()
            pages.append({"page": i, "text": text, "image": img, "broken": broken})
    return pages


def build_content(row: dict, sources: dict[str, list[dict]]) -> list[dict]:
    known = {k: row.get(k, "") for k in ("공고명", "기관", "장학금 카테고리", "모집 시작", "재단 마감", "교내 마감",
                                          "연중수시모집", "선발요건", "제출서류", "추천서 필요 여부", "금액", "선발 규모", "메모")}
    parts = [{"type": "text", "text": "[확인된 값]\n" + json.dumps(known, ensure_ascii=False, indent=1) + "\n\n[원문]"}]
    for fname, pages in sources.items():
        for p in pages:
            tag = f"[{fname} p.{p['page']}]"
            text = p["text"].strip()
            if p["image"]:
                if p.get("broken"):
                    note = "글자 정보가 조각나 순서·숫자가 깨졌을 수 있는 쪽. 숫자·날짜·시각은 이미지를 기준으로 읽어"
                elif len("".join(text.split())) >= IMAGE_PAGE_MIN_CHARS:
                    note = "글자와 이미지가 함께 있는 쪽. 이미지 속 글자도 원문이야"
                else:
                    note = "이미지로 된 쪽"
                parts.append({"type": "text", "text": f"\n{tag} ({note})" + (f"\n{text}" if text else "")})
                parts.append({"type": "image_url", "image_url": {"url": f"data:image/png;base64,{p['image']}"}})
            else:
                parts.append({"type": "text", "text": f"\n{tag}\n{text}"})
    return parts


# ---------------------------------------------------------------------------- 값 변환
def parse_dt(s: str, end: bool) -> str | None:
    s = (s or "").strip()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$", s)
    if not m:
        return None
    y, mo, d, hh, mm = m.groups()
    if hh is None:
        hh, mm = ("23", "59") if end else ("00", "00")
    return f"{y}-{mo}-{d}T{int(hh):02d}:{mm}:00+09:00"


def truthy(s: str) -> bool | None:
    s = (s or "").strip().upper()
    return True if s == "TRUE" else False if s == "FALSE" else None


def fix_condition(c: dict, issues: list[str]) -> dict | None:
    if not isinstance(c, dict) or not c.get("evidence"):
        issues.append(f"근거 문구 없는 조건 제외: {json.dumps(c, ensure_ascii=False)[:80]}")
        return None
    if c.get("field") == "special_status" and isinstance(c.get("value"), list):
        bad = [v for v in c["value"] if v not in SPECIAL]
        if bad:
            c["field"], c["op"] = "other", "manual"
    if c.get("op") not in OPS:
        c["op"] = "manual"
    if c.get("type") not in ("required", "exclude", "preferred"):
        c["type"] = "required"
    if c.get("field") == "other" or c.get("op") == "manual":
        c["judgeable"] = False
    if not isinstance(c.get("page"), int) or c["page"] < 1:
        c["page"] = None
    return {k: c.get(k) for k in ("type", "field", "op", "value", "unit", "exception", "judgeable", "evidence", "page", "file")}


def merge(row: dict, out: dict, files: list[str], issues: list[str]) -> dict:
    sid = row["id"]
    source = "internal" if row.get("source", "").strip() == "internal" else "external"
    rolling = truthy(row.get("연중수시모집")) is True
    foundation = parse_dt(row.get("재단 마감", ""), end=True)
    if row.get("재단 마감") and not foundation:
        if rolling:
            foundation = f"{date.today().year}-12-31T23:59:00+09:00"
            issues.append(f"재단 마감 '{row['재단 마감']}'이 날짜가 아니라 연중 수시로 보고 12/31로 둠")
        else:
            issues.append(f"재단 마감 '{row['재단 마감']}'을 날짜로 읽지 못함")
    app = out.get("application") or {}
    if app.get("method") not in METHODS:
        app["method"] = None
    rec = app.get("recommendation") or None
    need_rec = truthy(row.get("추천서 필요 여부"))
    if need_rec is not None:
        rec = {**(rec or {}), "required": need_rec}
    app["recommendation"] = rec
    app["forms"] = [
        {"name": FORM_KINDS[kind_of(f)][0], "required": True, "raw_file": f"data/raw/originals/{f}",
         "download_url": None, "feedback_upload": FORM_KINDS[kind_of(f)][1]}
        for f in files if kind_of(f) in FORM_KINDS
    ]
    docs = [{"name": d.get("name", ""), "required": bool(d.get("required", True)), "issuer_id": None}
            for d in (out.get("documents") or []) if isinstance(d, dict) and d.get("name")]
    if not docs and row.get("제출서류"):
        docs = [{"name": x.strip(), "required": True, "issuer_id": None} for x in row["제출서류"].split(";") if x.strip()]
        issues.append("모델이 서류를 못 뽑아 목록의 제출서류로 채움")
    dp = out.get("duplicate_policy")
    if isinstance(dp, dict):
        dp = {k: dp.get(k) for k in ("allowed", "note", "evidence", "page", "file")}
    ann = out.get("announce_at")
    if ann and not re.match(r"^\d{4}-\d{2}-\d{2}$", str(ann)):
        ann = None
    return {
        "id": sid, "source": source, "name": row["공고명"], "group_id": out.get("group_id") or sid,
        "organization": row["기관"], "category": row["장학금 카테고리"],
        "quota": row.get("선발 규모") or None, "amount": row.get("금액") or None,
        "purpose": out.get("purpose"), "evaluation_points": out.get("evaluation_points") or [],
        "recruit_start": parse_dt(row.get("모집 시작", ""), end=False),
        "deadlines": {"school": parse_dt(row.get("교내 마감", ""), end=True), "foundation": foundation},
        "announce_at": ann, "rolling": rolling,
        "conditions": [c for c in (fix_condition(c, issues) for c in out.get("conditions") or []) if c],
        "duplicate_policy": dp, "documents": docs,
        "application": {k: app.get(k) for k in ("method", "submit_url", "forms", "writing_rules", "ai_policy",
                                                 "evaluation", "interview", "recommendation", "essays")},
        "source_url": row.get("source_url") or None,
        "raw_files": [f"data/raw/originals/{f}" for f in files],
        "posted_at": None, "collected_at": None,
        "review": {"status": "draft", "reviewer": None, "reviewed_at": None},
    }


# ---------------------------------------------------------------------------- 검사
def _norm(s: str) -> str:
    return re.sub(r"\s+", "", s or "")


def check_evidence(doc: dict, sources: dict[str, list[dict]]) -> list[str]:
    """근거 문구가 그 파일·그 쪽에 있는지. 다른 쪽에서 찾으면 쪽·파일을 고쳐 줌."""
    notes = []
    items = list(doc.get("conditions") or [])
    if doc.get("duplicate_policy") and doc["duplicate_policy"].get("evidence"):
        items.append(doc["duplicate_policy"])
    for it in items:
        ev = _norm(it.get("evidence"))
        f, p = it.get("file"), it.get("page")
        pages = {(fn, pg["page"]): pg for fn, pgs in sources.items() for pg in pgs}
        target = pages.get((f, p))
        if target and ev in _norm(target["text"]):
            continue
        found = [(fn, pg) for (fn, pg), v in pages.items() if ev in _norm(v["text"])]
        if found:
            it["file"], it["page"] = found[0]
            notes.append(f"[쪽 자동 수정] \"{it['evidence'][:40]}\" → {found[0][0]} p.{found[0][1]}")
        elif target and target["image"]:
            notes.append(f"[이미지 속 글자] {f} p.{p}: \"{it['evidence'][:50]}\" — 원문 이미지와 대조 필요")
        else:
            notes.append(f"[근거 못 찾음] {f} p.{p}: \"{it['evidence'][:60]}\" — 원문과 대조해 고치거나 지워 주세요")
    return notes


def validate(doc: dict) -> str | None:
    from app.models import Scholarship
    try:
        Scholarship.model_validate(doc)
        return None
    except Exception as e:
        return str(e)


def write_check(sid: str, doc: dict, issues: list[str], ev_notes: list[str], model_notes: list[str],
                err: str | None, meta: dict, date_lines: list[str] | None = None) -> Path:
    manual = [c for c in doc.get("conditions", []) if not c.get("judgeable")]
    lines = [f"# {sid} 검수 체크리스트", "", f"- 공고명: {doc.get('name')}",
             f"- 조건 {len(doc.get('conditions', []))}개 (코드 판정 {len(doc.get('conditions', [])) - len(manual)}, 직접 확인 {len(manual)})",
             f"- 모델 {meta.get('model')} · 토큰 입력 {meta.get('in')} / 출력 {meta.get('out')} · 약 ${meta.get('usd')} · {meta.get('seconds')}초",
             "", "## 형식 검사", "통과" if not err else f"실패 — 고친 뒤 --check로 다시 검사\n```\n{err[:1500]}\n```",
             "", "## 근거 대조", *(f"- {n}" for n in ev_notes or ["모든 근거 문구가 원문 그 쪽에 있음"]),
             "", "## 모델이 남긴 확인 사항", *(f"- {n}" for n in model_notes or ["없음"]),
             "", "## 합치면서 생긴 사항", *(f"- {n}" for n in issues or ["없음"]),
             *(date_lines or []),
             "", "## 사람이 볼 것", "- 빠진 조건이 없는지 (지원 자격·제외·우대 문단 전체)",
             "- 날짜: 코드 검증·목록 대조에서 나온 항목을 원문과 비교",
             "- 숫자 기준(값, 이상·이하, 만점 기준)과 직접 확인으로 둔 조건이 맞는지",
             "- 제출서류·신청 방법·면접·추천서", "- 끝나면: python pipeline/extract_internal.py --approve " + sid + " --reviewer 이름"]
    path = STAGING / f"{sid}.check.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


# ---------------------------------------------------------------------------- 명령
def gather(row: dict) -> tuple[list[str], dict[str, list[dict]]]:
    files = files_for(row)
    return files, {f: read_pages(f) for f in files if f.lower().endswith(".pdf") and kind_of(f) not in FORM_KINDS}


def estimate(ids: list[str], rows: dict[str, dict]) -> None:
    price = llm.pricing(llm.model_name())
    total_in = total_out = 0
    for sid in ids:
        files, sources = gather(rows[sid])
        chars = sum(len(p["text"]) for pgs in sources.values() for p in pgs if not p["image"])
        imgs = sum(1 for pgs in sources.values() for p in pgs if p["image"])
        t_in = int(len(PROMPT) / 1.5 + chars / 1.5 + 1600 * imgs + 800)
        t_out = 4000
        total_in += t_in
        total_out += t_out
        print(f"{sid}: 원문 {sum(len(p) for p in sources.values())}쪽(이미지 {imgs}) · 입력 약 {t_in:,} · 출력 약 {t_out:,} 토큰")
    cost = llm.usd({"prompt_tokens": total_in, "completion_tokens": total_out}, price)
    print(f"\n합계 {len(ids)}건 · 입력 약 {total_in:,} · 출력 약 {total_out:,} 토큰 · 모델 {llm.model_name()}"
          + (f" · 약 ${cost:.3f}" if cost is not None else " · 단가 조회 실패"))
    print("※ 출력 토큰은 공고당 4,000으로 어림잡은 값이에요. 실제 사용량은 추출 후 extract_log.jsonl에 기록돼요.")


def run_dates(sid: str, row: dict, sources: dict[str, list[dict]], price: dict | None) -> dict | None:
    """원문에서 날짜만 따로 읽어 data/extracted_dates/<ID>.json에 저장. 실패해도 조건 추출은 계속."""
    try:
        data, reply = dates.extract(row, build_content(row, sources))
    except Exception as e:
        print(f"{sid}: 날짜 추출 실패 — {type(e).__name__}: {str(e)[:200]}")
        return None
    rec = dates.save(sid, row, data, reply, llm.usd(reply.usage, price))
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": rec["extracted_at"], "id": sid, "step": "dates", "model": reply.model,
                            "in": reply.usage.get("prompt_tokens"), "out": reply.usage.get("completion_tokens"),
                            "usd": rec["usd"], "seconds": reply.seconds, "review_needed": rec["review_needed"]},
                           ensure_ascii=False) + "\n")
    print(f"{sid}: 날짜 {len(rec.get('dates') or [])}개 · 확인 필요 {len(rec['validation']) + len(rec['list_compare'])}건"
          f" · 약 ${rec['usd']} · {reply.seconds}초")
    return rec


def extract(sid: str, row: dict, price: dict | None) -> None:
    files, sources = gather(row)
    reply = llm.chat(build_content(row, sources), PROMPT)
    STAGING.mkdir(parents=True, exist_ok=True)
    issues: list[str] = []
    try:
        out = llm.parse_json(reply.text)
    except Exception as e:
        (STAGING / f"{sid}.raw.txt").write_text(reply.text, encoding="utf-8")
        print(f"{sid}: 모델 답을 JSON으로 읽지 못함 ({e}) → data/staging/{sid}.raw.txt")
        return
    doc = merge(row, out, files, issues)
    ev_notes = check_evidence(doc, sources)
    err = validate(doc)
    cost = llm.usd(reply.usage, price)
    meta = {"model": reply.model, "in": reply.usage.get("prompt_tokens"), "out": reply.usage.get("completion_tokens"),
            "usd": round(cost, 4) if cost is not None else None, "seconds": reply.seconds}
    (STAGING / f"{sid}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    drec = run_dates(sid, row, sources, price)
    write_check(sid, doc, issues, ev_notes, out.get("notes") or [], err, meta, dates.check_lines(drec))
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": datetime.now().isoformat(timespec="seconds"), "id": sid, **meta,
                            "conditions": len(doc["conditions"]), "evidence_flags": len(ev_notes),
                            "valid": err is None}, ensure_ascii=False) + "\n")
    flag = "형식 통과" if err is None else "형식 오류"
    print(f"{sid}: 조건 {len(doc['conditions'])}개 · {flag} · 근거 확인 필요 {len(ev_notes)}건 · "
          f"토큰 {meta['in']}/{meta['out']} · 약 ${meta['usd']} · {meta['seconds']}초")


def recheck(sid: str, rows: dict[str, dict]) -> None:
    path = STAGING / f"{sid}.json"
    doc = json.loads(path.read_text(encoding="utf-8"))
    _, sources = gather(rows[sid])
    notes = check_evidence(doc, sources)
    err = validate(doc)
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{sid}: {'형식 통과' if err is None else '형식 오류'} · 근거 확인 필요 {len(notes)}건")
    for n in notes:
        print("  -", n)
    if err:
        print(err[:1500])


def approve(sid: str, reviewer: str) -> None:
    path = STAGING / f"{sid}.json"
    doc = json.loads(path.read_text(encoding="utf-8"))
    doc["review"] = {"status": "approved", "reviewer": reviewer, "reviewed_at": date.today().isoformat()}
    err = validate(doc)
    if err:
        raise SystemExit(f"{sid}: 형식 오류라 승인할 수 없어요\n{err[:1500]}")
    dest = APPROVED / doc["source"] / f"{sid}.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    path.unlink()
    (STAGING / f"{sid}.check.md").unlink(missing_ok=True)
    print(f"{sid}: 승인 → {dest.relative_to(ROOT)}")


def main() -> None:
    ap = argparse.ArgumentParser(description="공고 원문 → 조건표 JSON 초안")
    ap.add_argument("ids", nargs="*", help="공고 ID (예: EX-2026-024)")
    ap.add_argument("--all", action="store_true", help="목록 전체 (이미 있는 건 건너뜀)")
    ap.add_argument("--estimate", action="store_true", help="예상 토큰·비용만 계산")
    ap.add_argument("--check", action="store_true", help="staging 초안 다시 검사")
    ap.add_argument("--approve", action="store_true", help="staging 초안 승인")
    ap.add_argument("--reviewer", help="--approve 할 때 검수자 이름")
    ap.add_argument("--dates", action="store_true",
                    help="날짜만 원문에서 다시 읽기 → data/extracted_dates/<ID>.json (승인된 공고도 포함, 조건표는 안 건드림)")
    a = ap.parse_args()

    rows = load_list()
    ids = list(rows) if a.all else a.ids
    unknown = [i for i in ids if i not in rows]
    if unknown or not ids:
        raise SystemExit(f"목록에 없는 ID: {unknown}" if unknown else "공고 ID나 --all을 주세요")

    if a.check:
        for i in ids:
            recheck(i, rows)
        return
    if a.approve:
        if not a.reviewer:
            raise SystemExit("--reviewer 이름을 주세요")
        for i in ids:
            approve(i, a.reviewer)
        return
    if a.dates:
        price = llm.pricing(llm.model_name())
        for i in ids:
            try:
                run_dates(i, rows[i], gather(rows[i])[1], price)
            except Exception as e:
                print(f"{i}: 실패 — {type(e).__name__}: {str(e)[:300]}")
        return
    if a.all:
        done = {p.stem for p in APPROVED.glob("*/*.json")} | {p.stem for p in STAGING.glob("*.json")}
        ids = [i for i in ids if i not in done]
    if a.estimate:
        estimate(ids, rows)
        return

    before = llm.credits()
    price = llm.pricing(llm.model_name())
    for i in ids:
        try:
            extract(i, rows[i], price)
        except Exception as e:
            print(f"{i}: 실패 — {type(e).__name__}: {str(e)[:300]}")
    after = llm.credits()
    if before and after:
        print(f"\n크레딧 잔액: 실행 전 {json.dumps(before, ensure_ascii=False)[:120]} → 실행 후 {json.dumps(after, ensure_ascii=False)[:120]}")


if __name__ == "__main__":
    main()
