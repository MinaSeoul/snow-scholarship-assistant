"""날짜 정확도 실험 실행 — 서비스 파이프라인의 날짜 단계(pipeline/dates.py)를 그대로 불러 씀

실험 수치 = 실제 파이프라인 날짜 추출 성능이 되도록, 프롬프트·원문 판독(이미지 처리 포함)·모델 호출을 파이프라인과 공유함.
실험에서만 다른 점: 공고명 등에 섞인 날짜 힌트도 가린 masked_notice_list.csv를 씀 (파이프라인은 원래 공고명 사용).
결과는 runs/<이름>/ 에만 저장 (data/extracted_dates/는 건드리지 않음).

실행 (레포 루트에서):
  python eval/date_experiment/run_date_extract.py --run 이름 EX-2026-013 EX-2026-017
  python eval/date_experiment/run_date_extract.py --run 이름 --all
  python eval/date_experiment/run_date_extract.py --set synthetic --run 이름 --all   (가상 어려운 사례)
채점: python eval/date_experiment/score_dates.py 이름
"""
import csv, json, sys, time
from datetime import date, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import llm  # noqa: E402
import dates  # noqa: E402
import extract_internal as ex  # noqa: E402

MASKED = HERE / "masked_notice_list.csv"
REF_DATE = date(2026, 12, 2)  # 실험 기준일 고정 (정답표 작성 시점과 맞춤, 다시 돌려도 같은 조건)


def main():
    args = sys.argv[1:]
    run = datetime.now().strftime("%Y%m%d_%H%M")
    if "--run" in args:
        i = args.index("--run"); run = args[i + 1]; del args[i:i + 2]
    list_csv = MASKED
    if "--set" in args:  # --set synthetic: 가상 어려운 사례 (synthetic/)
        i = args.index("--set"); name = args[i + 1]; del args[i:i + 2]
        if name != "synthetic":
            sys.exit(f"알 수 없는 세트: {name}")
        list_csv = HERE / "synthetic" / "synthetic_list.csv"
        ex.ORIGINALS = HERE / "synthetic" / "originals"
    rows = {r["id"]: r for r in csv.DictReader(list_csv.open(encoding="utf-8-sig", newline=""))}
    ids = list(rows) if args == ["--all"] else args
    if not ids:
        sys.exit(__doc__)
    bad = [i for i in ids if i not in rows]
    if bad:
        sys.exit(f"목록에 없는 ID: {bad}")
    out = HERE / "runs" / run
    out.mkdir(parents=True, exist_ok=True)
    price = llm.pricing(llm.model_name())
    total = 0.0
    for sid in ids:
        t0 = time.time()
        row = rows[sid]
        try:
            data, reply = dates.extract(row, ex.build_content(row, ex.gather(row)[1]), REF_DATE)
            cost = llm.usd(reply.usage, price) or 0.0
            total += cost
            ok = not data.get("parse_error")
            rec = {"id": sid, "model": reply.model, **data,
                   "validation": dates.validate(data.get("dates") or []) if ok else []}
            log = {"id": sid, "ok": ok, "seconds": reply.seconds, "usage": reply.usage, "usd": cost}
        except Exception as e:
            rec = {"id": sid, "error": str(e)}
            log = {"id": sid, "ok": False, "error": str(e)[:300]}
        (out / f"{sid}.json").write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
        with (out / "_log.jsonl").open("a", encoding="utf-8") as f:
            f.write(json.dumps(log, ensure_ascii=False) + "\n")
        print(f"{sid}: {'성공' if log['ok'] else '실패'} · {time.time() - t0:.0f}초 · ${log.get('usd', 0):.4f}")
    print(f"\n완료 → {out}  (합계 약 ${total:.4f})")
    print(f"채점: python eval/date_experiment/score_dates.py {run}")


if __name__ == "__main__":
    main()
