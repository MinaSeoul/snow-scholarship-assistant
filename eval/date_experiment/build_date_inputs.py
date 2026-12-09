"""날짜 정확도 실험(F) 입력·정답 만들기

만드는 파일 (이 폴더 안):
  masked_notice_list.csv  AI 입력용 공고 목록. 날짜 칸·연중수시모집·메모를 비우고, 다른 글 칸의 날짜 표현은 [날짜 가림]으로 바꿈
  mask_log.csv            무엇을 가렸는지 기록 (공고·칸·원래 값)
  date_gold.csv           정답표. 공고 목록 CSV의 사람이 확인한 날짜 + 원문에서 자동으로 찾은 근거 후보(파일·쪽·문장)

원문 PDF(data/raw/originals/)는 그대로 둠. AI가 날짜를 읽어야 하는 대상이 원문이기 때문.
실행: python eval/date_experiment/build_date_inputs.py   (pymupdf 필요)
"""
import csv, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "data" / "raw" / "notice_list_20261101.csv"
ORIG = ROOT / "data" / "raw" / "originals"
APPROVED = ROOT / "data" / "scholarships"
OUT = Path(__file__).resolve().parent

DATE_COLS = {"모집 시작": "recruit_start", "재단 마감": "foundation_deadline", "교내 마감": "school_deadline"}
BLANK_COLS = list(DATE_COLS) + ["연중수시모집", "메모"]
TEXT_COLS = ["공고명", "CSV 상품명", "선발요건", "제출서류", "금액", "선발 규모", "추천서 필요 여부"]
FORMS = ("application_form", "essay_form", "recommendation_form")

# 다른 글 칸에서 가릴 날짜 표현 (연도만 있는 '2027년도'는 남김)
MASK_RE = re.compile(
    r"\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}\s*일?\.?(?:\s*\([^)]{1,3}\))?(?:\s*\d{1,2}:\d{2})?"
    r"|\d{4}\s*년\s*\d{1,2}\s*월(?:\s*\d{1,2}\s*일)?"
    r"|\d{1,2}\s*월\s*\d{1,2}\s*일(?:\s*\([^)]{1,3}\))?"
    r"|(?<![\d.])\d{2}\.\s*\d{1,2}\.\s*\d{1,2}\.?"
    r"|~\s*\d{1,2}/\d{1,2}"
    r"|\d{1,2}:\d{2}"
)


def mask_text(s):
    return MASK_RE.sub("[날짜 가림]", s), MASK_RE.findall(s)


def parse(raw):
    raw = (raw or "").strip()
    m = re.match(r"^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?$", raw)
    if m:
        return m.group(1), (m.group(2).zfill(5) if m.group(2) else "")
    return "", ""


def read_pdf_lines(names):
    import pymupdf
    lines = []
    for n in names:
        p = ORIG / n
        if not p.exists():
            continue
        with pymupdf.open(p) as doc:
            for i, pg in enumerate(doc, start=1):
                txt = pg.get_text()
                for ln in txt.splitlines():
                    if ln.strip():
                        lines.append((n, i, ln.strip()))
    return lines


def date_patterns(d):
    y, m, dd = (int(x) for x in d.split("-"))
    return [
        re.compile(rf"{y}\s*[-./년]\s*0?{m}\s*[-./월]\s*0?{dd}(?!\d)"),
        re.compile(rf"(?<!\d)0?{m}\s*월\s*0?{dd}\s*일"),
        re.compile(rf"(?<![\d.]){str(y)[2:]}\s*\.\s*0?{m}\s*\.\s*0?{dd}(?!\d)"),
        re.compile(rf"(?<![\d.]){m}\s*[./]\s*0?{dd}(?![\d])"),
    ]


GOOD = ("접수", "신청", "마감", "모집", "기간", "까지", "기한", "제출", "발표", "선발", "지급", "추천")
BAD = ("게시기간", "작성일", "기준일", "발급", "등록일", "이후에 발행", "공고일")


def find_evidence(d, lines, time=""):
    if not d:
        return "", "", "", ""
    hits = []
    for strength, pat in enumerate(date_patterns(d)):
        for f, pg, ln in lines:
            if pat.search(ln):
                score = strength * 10 - sum(k in ln for k in GOOD) * 3 + sum(k in ln for k in BAD) * 20
                hits.append((score, f, pg, ln))
    if not hits:
        return "", "", "", "원문 글자에서 못 찾음 (이미지 쪽·다른 표기일 수 있음) → 직접 확인"
    hits.sort(key=lambda h: h[0])
    score, f, pg, ln = hits[0]
    notes = ["자동 후보"]
    if len(hits) > 1:
        notes.append(f"같은 날짜 {len(hits)}곳")
    if any(k in ln for k in BAD):
        notes.append("게시·작성·기준일 줄일 수 있음 → 직접 확인")
    if time:
        h = int(time[:2])
        tpats = [time, f"{h}시", f"{h}:00"] + ([f"오후 {h-12}시", f"오후{h-12}시"] if h > 12 else []) + (["정오"] if h == 12 else [])
        if not any(t in ln for t in tpats):
            notes.append(f"근거 문장에 시각({time}) 없음 → 직접 확인")
    return ln[:200], f, str(pg), " · ".join(notes)


def main():
    rows = list(csv.DictReader(SRC.open(encoding="utf-8-sig", newline="")))
    fields = list(rows[0].keys())
    approved = {}
    for f in APPROVED.glob("*/*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        approved[d["id"]] = d

    masked, log, gold = [], [], []
    lines_by_id = {}
    for r in rows:
        sid = r["id"]
        m = dict(r)
        for c in BLANK_COLS:
            if r.get(c, "").strip():
                log.append({"id": sid, "column": c, "action": "칸 비움", "original": r[c]})
            m[c] = ""
        for c in TEXT_COLS:
            new, found = mask_text(r.get(c, ""))
            if found:
                log.append({"id": sid, "column": c, "action": "날짜 표현 가림", "original": " / ".join(found)})
            m[c] = new
        masked.append(m)

        names = [a.strip() for a in r.get("attachments", "").split(",") if a.strip()]
        lines = read_pdf_lines([n for n in names if not any(k in n for k in FORMS)])
        lines_by_id[sid] = lines
        rolling = r.get("연중수시모집", "").strip().upper() == "TRUE"
        for col, typ in DATE_COLS.items():
            raw = r.get(col, "").strip()
            date, time = parse(raw)
            if not raw:
                status = "not_stated"
            elif not date:
                status = "non_date_text"
            elif rolling and typ == "foundation_deadline":
                status = "rolling"
            else:
                status = "explicit"
            ev, ef, ep, en = find_evidence(date, lines, time)
            gold.append({
                "id": sid, "source": r["source"], "type": typ, "gold_source": "공고 목록 CSV",
                "csv_raw": raw, "date": date, "time": time,
                "precision": "datetime" if time else ("date" if date else ""),
                "status": status, "rolling": "TRUE" if rolling else "FALSE",
                "evidence_text": ev, "evidence_file": ef, "evidence_page": ep, "evidence_note": en,
                "memo": r.get("메모", "").strip(),
            })
        ann = (approved.get(sid) or {}).get("announce_at")
        if ann:
            ev, ef, ep, en = find_evidence(ann, lines)
            gold.append({
                "id": sid, "source": r["source"], "type": "announce", "gold_source": "승인본 JSON announce_at (참고용)",
                "csv_raw": "", "date": ann, "time": "", "precision": "date", "status": "explicit",
                "rolling": "TRUE" if rolling else "FALSE",
                "evidence_text": ev, "evidence_file": ef, "evidence_page": ep, "evidence_note": en,
                "memo": r.get("메모", "").strip(),
            })

    ov_path = OUT / "gold_overrides.csv"
    if ov_path.exists():
        for o in csv.DictReader(ov_path.open(encoding="utf-8-sig")):
            for g in gold:
                if g["id"] == o["id"] and g["type"] == o["type"]:
                    g.update({"date": o["date"], "time": o["time"], "status": o["status"],
                              "precision": "datetime" if o["time"] else ("date" if o["date"] else "")})
                    g["time_optional"] = o.get("time_optional", "")
                    g["override_reason"] = o["reason"]
                    if o["date"] and not g["evidence_text"]:
                        g["evidence_text"], g["evidence_file"], g["evidence_page"], g["evidence_note"] = find_evidence(o["date"], lines_by_id[g["id"]], o["time"])
        for g in gold:
            g.setdefault("time_optional", ""); g.setdefault("override_reason", "")

    def write(name, data, cols):
        with (OUT / name).open("w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(data)

    write("masked_notice_list.csv", masked, fields)
    write("mask_log.csv", log, ["id", "column", "action", "original"])
    write("date_gold.csv", gold, list(gold[0].keys()))
    print(f"공고 {len(rows)}건 · 정답 행 {len(gold)} · 가림 기록 {len(log)}")


if __name__ == "__main__":
    main()
