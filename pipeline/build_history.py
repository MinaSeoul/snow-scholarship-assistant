"""공고 이력표(data/history.csv)에 올해 공고를 1줄씩 넣는다.

11/26 확정한 이력표 형식 기준
- 같은 장학은 group_id로 묶음 (Q1), 공고 1회 = 1줄 (Q3)
- 연중 수시 공고(rolling: true)는 넣지 않음 (Q7)
- 근거 링크(source_url)가 없으면 넣지 않음 (Q6)
- 날짜는 게시일·모집 시작일·마감일 중 하나 이상 있으면 저장 (Q5)
- source_url: 링크가 여러 개(" | "로 구분)면 첫 번째만
- recruit_end: 학생이 먼저 맞춰야 하는 마감 = 교내 마감이 있으면 교내, 없으면 재단 마감

지난 해 공고(사람이 찾아서 넣은 줄)는 그대로 두고, 올해 줄만 새로 쓰거나 고친다.
같은 줄 판단 기준: (group_id, source_url)

사용법 (레포 루트에서)
  python pipeline/build_history.py           # 미리보기만 (파일 안 바꿈)
  python pipeline/build_history.py --write   # data/history.csv에 반영
"""
import csv
import glob
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.models import HistoryRow  # noqa: E402

HISTORY = ROOT / "data" / "history.csv"
COLUMNS = ["group_id", "name", "source", "posted_at", "recruit_start", "recruit_end", "source_url"]


def day(value):
    return value[:10] if value else ""


def current_rows():
    rows, skipped = [], []
    for p in sorted(glob.glob(str(ROOT / "data/scholarships/*/*.json"))):
        d = json.loads(Path(p).read_text(encoding="utf-8"))
        if d.get("rolling"):
            skipped.append((d["id"], "연중 수시 (Q7)"))
            continue
        if not d.get("source_url"):
            skipped.append((d["id"], "근거 링크 없음 (Q6)"))
            continue
        dl = d.get("deadlines") or {}
        row = {
            "group_id": d["group_id"],
            "name": d["name"],
            "source": d["source"],
            "posted_at": day(d.get("posted_at")),
            "recruit_start": day(d.get("recruit_start")),
            "recruit_end": day(dl.get("school") or dl.get("foundation")),
            "source_url": d["source_url"].split(" | ")[0].strip(),  # 링크가 여러 개면 첫 번째(원 출처)만
        }
        if not (row["posted_at"] or row["recruit_start"] or row["recruit_end"]):
            skipped.append((d["id"], "날짜 없음 (Q5)"))
            continue
        HistoryRow.model_validate({k: (v or None) for k, v in row.items()})
        rows.append((d["id"], row))
    return rows, skipped


def main(write: bool) -> None:
    existing = []
    if HISTORY.exists():
        with HISTORY.open(encoding="utf-8", newline="") as f:
            existing = [r for r in csv.DictReader(f)]
    index = {(r["group_id"], r["source_url"]): i for i, r in enumerate(existing)}

    rows, skipped = current_rows()
    added = updated = 0
    for sid, row in rows:
        key = (row["group_id"], row["source_url"])
        if key in index:
            if existing[index[key]] != row:
                existing[index[key]] = row
                updated += 1
        else:
            index[key] = len(existing)
            existing.append(row)
            added += 1
        flag = "" if (row["recruit_start"] or row["posted_at"]) else "  ← 마감일만 있음: 시기 계산에 못 씀, 게시일 찾아 넣기"
        print(sid, row["group_id"], row["posted_at"] or "-", row["recruit_start"] or "-", row["recruit_end"] or "-", sep=" | ", end=flag + "\n")

    print(f"\n올해 줄 {len(rows)}개 (추가 {added}, 수정 {updated}) / 제외 {len(skipped)}개")
    for sid, why in skipped:
        print("  제외:", sid, why)
    groups = {r["group_id"] for r in existing}
    print(f"이력표 전체 {len(existing)}줄, group {len(groups)}개")

    if write:
        existing.sort(key=lambda r: (r["group_id"], r["recruit_start"] or r["posted_at"] or r["recruit_end"]))
        with HISTORY.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS, lineterminator="\n")
            w.writeheader()
            w.writerows(existing)
        print("data/history.csv에 반영함")


if __name__ == "__main__":
    main("--write" in sys.argv)
