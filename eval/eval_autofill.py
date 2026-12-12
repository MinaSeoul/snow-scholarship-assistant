import argparse
import csv
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.services import notice_extract, notice_files, scholarships
from app.snowchat.gateway import get_gateway_client

GOLD = ROOT / "eval" / "gold" / "autofill"
RESULTS = ROOT / "eval" / "autofill_runs"
EXACT = ["source", "category", "method", "recommendation"]
DATES = ["recruit_start", "deadline_school", "deadline_foundation", "announce_at"]
TEXTS = ["name", "organization", "amount", "quota", "recommendation_from"]
IDS = ["contact_email", "contact_phone", "source_url", "submit_url"]
NOTES = ["submit_address"]
UNSURE = re.compile(r"확인\s*불가|\(없음\)")
LABELS = {
    "source": "구분(교내·교외)", "category": "유형", "method": "제출 방법", "recommendation": "추천서 필요",
    "recruit_start": "모집 시작", "deadline_school": "교내 마감", "deadline_foundation": "재단 마감", "announce_at": "발표일",
    "name": "공고명", "organization": "기관", "amount": "지원 금액", "quota": "선발 규모", "recommendation_from": "추천인",
    "contact_email": "문의 이메일", "contact_phone": "문의 전화", "source_url": "공고 원문 링크", "submit_url": "제출처 링크",
    "submit_address": "제출처 주소", "rolling": "연중 수시 모집",
}


def norm(text):
    return re.sub(r"[\s\W_]+", "", (text or "").lower())


def sim(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0.0
    ratio = SequenceMatcher(None, a, b).ratio()
    return max(ratio, 0.9) if a in b or b in a else ratio


def id_norm(key, text):
    text = (text or "").strip().lower()
    if key == "contact_phone":
        return re.sub(r"\D", "", text)
    if key in ("source_url", "submit_url"):
        return re.sub(r"^https?://(www\.)?", "", text).rstrip("/#")
    return text


def money(text):
    text = (text or "").replace(",", "").replace(" ", "")
    found = set()
    units = {"천만": 10000000, "백만": 1000000, "십만": 100000, "만": 10000, "천": 1000, "억": 100000000, "": 1}
    for number, unit in re.findall(r"(\d+(?:\.\d+)?)(천만|백만|십만|만|천|억)?원", text):
        found.add(round(float(number) * units[unit] / 10000, 1))
    for number in re.findall(r"(\d+)백만", text):
        found.add(float(number) * 100)
    return found


def same(key, gold, pred):
    if key == "submit_address":
        return sim(gold, pred) >= 0.5
    if key == "amount" and money(gold):
        return money(gold) <= money(pred)
    if key in EXACT:
        return gold == pred
    if key in DATES:
        return gold[:10] == pred[:10]
    if key in IDS:
        a, b = id_norm(key, gold), id_norm(key, pred)
        return a == b or (bool(a) and bool(b) and (a in b or b in a))
    if key in ("amount", "quota"):
        numbers = set(re.findall(r"\d+", gold.replace(",", "")))
        if numbers and not numbers & set(re.findall(r"\d+", pred.replace(",", ""))):
            return False
    return sim(gold, pred) >= 0.6


def grade_field(key, gold, pred, rolling):
    value, pred = gold["value"].strip(), (pred or "").strip()
    if not value and not pred:
        return None
    if key in DATES and not pred and rolling:
        return "맞음"
    if not pred:
        return "맞음" if gold["empty_ok"] else "놓침"
    if not value:
        return "맞음" if any(same(key, o, pred) for o in gold["also_ok"]) else "정답에 없는 값"
    return "맞음" if same(key, value, pred) or any(same(key, o, pred) for o in gold["also_ok"]) else "틀림"


def match(gold_items, pred_items, scorer, threshold=0.5):
    pairs = sorted(((scorer(g, p), i, j) for i, g in enumerate(gold_items) for j, p in enumerate(pred_items)), reverse=True)
    used_g, used_p, found = set(), set(), {}
    for score, i, j in pairs:
        if score < threshold or i in used_g or j in used_p:
            continue
        used_g.add(i)
        used_p.add(j)
        found[i] = j
    return found


def condition_score(g, p):
    return max(sim(g["evidence"], p["evidence"]), sim(g["text"], p["text"]) * 0.9)


def doc_parts(name):
    who, _, rest = name.rpartition(":") if re.match(r"^[^(:]{1,15}:", name) else ("", "", name)
    core = re.split(r"[(\[]", rest, maxsplit=1)[0]
    return core, who + " " + " ".join(re.findall(r"[(\[]([^)\]]*)", rest))


def doc_score(g, p):
    g_core, g_note = doc_parts(g["name"])
    p_core, p_note = doc_parts(p["name"])
    core = sim(g_core, p_core)
    if core < 0.6:
        return sim(g["name"], p["name"])
    return max(sim(g["name"], p["name"]), 0.7 * core + 0.3 * sim(g_note, p_note))


def post_score(g, p):
    return max(sim(g["title"], p["title"]), sim(g["evidence"], p.get("evidence") or ""))


def extract_one(sid, gold, gateway, out_dir):
    s = scholarships.get_base_scholarship(sid)
    uploads = notice_files.notice_uploads(s)
    if not uploads:
        return {"id": sid, "error": "원문 파일 없음(data/raw/originals 확인)"}
    started = time.monotonic()
    try:
        result = notice_extract.extract(uploads, "", gateway)
        picked = ""
        if len(result.programs) > 1:
            picked = max(result.programs, key=lambda p: SequenceMatcher(None, p, gold.get("program") or gold["name"]).ratio())
            result = notice_extract.extract(uploads, "", gateway, target=picked)
        rec = {"id": sid, "seconds": round(time.monotonic() - started, 1), "picked": picked, "result": result.model_dump()}
    except Exception as e:
        rec = {"id": sid, "error": f"{type(e).__name__}: {e}"[:300]}
    (out_dir / f"{sid}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
    return rec


def score(rec, gold):
    rows = [{"공고 ID": gold["id"], **row} for row in score_rows(rec, gold)]
    return rows


def score_rows(rec, gold):
    rows = []
    name = gold["name"]
    result = rec.get("result")
    if not result:
        return [{"공고명": name, "구분": "오류", "항목": "", "정답": "", "AI 값": rec.get("error", ""), "판정": "실패"}]
    pred = dict(result["fields"])
    pred["submit_address"] = next((n["text"].removeprefix("제출처: ") for n in result.get("extra_notes") or [] if n.get("kind") == "제출처·연락처"), "")
    for key in EXACT + DATES + TEXTS + IDS + NOTES:
        verdict = grade_field(key, gold["fields"][key], pred.get(key), gold["rolling"] and result.get("rolling"))
        if verdict:
            rows.append({"공고명": name, "구분": "단일 항목", "항목": LABELS[key], "정답": gold["fields"][key]["value"], "AI 값": pred.get(key, ""), "판정": verdict})
    if gold["rolling"] or result.get("rolling"):
        want, got = "예" if gold["rolling"] else "아니오", "예" if result.get("rolling") else "아니오"
        rows.append({"공고명": name, "구분": "단일 항목", "항목": LABELS["rolling"], "정답": want, "AI 값": got, "판정": "맞음" if want == got else "틀림"})
    for kind, gold_items, pred_items, scorer, show in (
        ("자격 조건", gold["conditions"], result["conditions"], condition_score, lambda c: f"{c['text']} — {c['evidence']}"),
        ("제출 서류", gold["documents"], result["documents"], doc_score, lambda d: d["name"]),
        ("받은 뒤 지킬 것", gold["post_award"], result["post_award"], post_score, lambda p: f"{p['title']} — {p.get('evidence') or ''}"),
    ):
        found = match(gold_items, pred_items, scorer)
        for i, g in enumerate(gold_items):
            p = pred_items[found[i]] if i in found else None
            verdict = "놓침" if p is None else "맞음"
            if p is not None and kind == "자격 조건" and g["type"] != p["type"]:
                verdict = "종류 다름"
            rows.append({"공고명": name, "구분": kind, "항목": kind, "정답": show(g), "AI 값": show(p) if p else "", "판정": verdict})
        for j, p in enumerate(pred_items):
            if j not in found.values():
                rows.append({"공고명": name, "구분": kind, "항목": kind, "정답": "", "AI 값": show(p), "판정": "정답에 없는 값"})
    rows.extend(body_rows(rec, gold, result))
    return rows


def body_rows(rec, gold, result):
    body = result["fields"].get("notice_text", "")
    s = scholarships.get_base_scholarship(gold["id"])
    pages, _ = notice_extract.read_pages(notice_files.validate(notice_files.notice_uploads(s), set()), "")
    source = "\n\n".join(p.text.strip() for p in pages if p.text.strip())
    picked = rec.get("picked") or ""
    others = [p for p in result.get("programs") or [] if p != picked and len(norm(p)) >= 4] if picked else []
    school = notice_extract.other_school(result["fields"].get("source_url", ""))
    checks = [
        ("본문 있음", bool(body.strip()), f"{len(body)}자"),
        ("확인 불가·(없음) 문구 없음", not UNSURE.search(body), ", ".join(sorted(set(UNSURE.findall(body))))),
        ("숫자가 원문과 같음", any(p.image for p in pages) or notice_extract.body_matches(body, source, partial=bool(picked)), "그림 공고는 건너뜀" if any(p.image for p in pages) else ""),
        ("줄바꿈으로 항목이 나뉨", body.count("\n\n") >= 2 or len(body) < 400, f"빈 줄 {body.count(chr(10) * 2)}개"),
    ]
    if picked:
        heads = [norm(re.sub(r"^\W*(?:[가-하]\.|\d+[.)]|[①-⑳])?\s*", "", line).split(":")[0]) for line in body.splitlines()]
        leaked = [p for p in others if any(h.startswith(norm(p)) for h in heads if h)]
        checks.append(("다른 장학금 내용 없음", not leaked, ", ".join(leaked)))
    if school:
        leaked = re.findall(rf"[\w.-]+@[\w.-]*{re.escape(school)}", body)
        checks.append((f"다른 대학({school}) 연락처 없음", not leaked, ", ".join(leaked)))
    return [{"공고명": gold["name"], "구분": "공고 본문", "항목": label, "정답": "", "AI 값": detail, "판정": "맞음" if ok else "틀림"} for label, ok, detail in checks]


REVIEW_KEYS = ("공고 ID", "구분", "항목", "정답", "AI 값")
COVERED = ("맞음", "종류 다름", "다른 줄에 있음")
AI_OK = ("맞음", "종류 다름", "정답 밖 맞음", "놓침")


def apply_review(rows, out_dir):
    path = out_dir / "검토.json"
    review = {tuple(r[k] for k in REVIEW_KEYS): r for r in json.loads(path.read_text(encoding="utf-8"))} if path.exists() else {}
    for row in rows:
        found = review.get(tuple(row[k] for k in REVIEW_KEYS))
        row["최종 판정"] = found["최종"] if found else row["판정"]
        row["검토 메모"] = found.get("메모", "") if found else ""
    return bool(review)


def list_scores(rows, key):
    n_gold = sum(r["정답"] != "" for r in rows)
    n_pred = sum(r["AI 값"] != "" for r in rows)
    covered = sum(r["정답"] != "" and r[key] in COVERED for r in rows)
    good = sum(r["AI 값"] != "" and r[key] in AI_OK for r in rows)
    recall = covered / n_gold if n_gold else 0
    precision = good / n_pred if n_pred else 0
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0
    return recall, precision, f1


def summary(rows, key="판정"):
    lines = []
    singles = [r for r in rows if r["구분"] == "단일 항목"]
    if singles:
        ok = sum(r[key] == "맞음" for r in singles)
        lines.append(f"단일 항목: {ok}/{len(singles)} 맞음 ({ok / len(singles):.1%})")
    body = [r for r in rows if r["구분"] == "공고 본문"]
    if body:
        lines.append(f"공고 본문 점검: {sum(r[key] == '맞음' for r in body)}/{len(body)} 통과")
    for kind in ("자격 조건", "제출 서류", "받은 뒤 지킬 것"):
        recall, precision, f1 = list_scores([r for r in rows if r["구분"] == kind], key)
        lines.append(f"{kind}: 찾음 {recall:.1%}, 맞게 찾음 {precision:.1%}, F1 {f1:.1%}")
    failed = sum(r["판정"] == "실패" for r in rows)
    if failed:
        lines.append(f"실패한 공고: {failed}건")
    return lines


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("ids", nargs="*")
    parser.add_argument("--reuse", help="이전에 뽑은 결과 폴더를 다시 채점만 해요")
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    golds = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(GOLD.glob("*.json"))}
    ids = [i for i in golds if not args.ids or i in args.ids]
    if args.reuse:
        out_dir = Path(args.reuse)
        records = [json.loads((out_dir / f"{i}.json").read_text(encoding="utf-8")) for i in ids if (out_dir / f"{i}.json").exists()]
    else:
        out_dir = RESULTS / time.strftime("%Y%m%d-%H%M%S")
        out_dir.mkdir(parents=True)
        gateway = get_gateway_client()
        with ThreadPoolExecutor(args.workers) as pool:
            records = list(pool.map(lambda i: extract_one(i, golds[i], gateway, out_dir), ids))
    rows = [row for rec in records for row in score(rec, golds[rec["id"]])]
    reviewed = apply_review(rows, out_dir)
    with open(out_dir / "채점.csv", "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["공고 ID", "공고명", "구분", "항목", "정답", "AI 값", "판정", "최종 판정", "검토 메모"])
        writer.writeheader()
        writer.writerows(rows)
    lines = ["[코드 채점]", *summary(rows)]
    if reviewed:
        lines += ["", "[검토 반영]", *summary(rows, "최종 판정")]
    (out_dir / "요약.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    print(f"결과: {out_dir}")


if __name__ == "__main__":
    main()
