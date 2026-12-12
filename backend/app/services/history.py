"""예년 공고 시기 계산

data/history.csv(공고 한 회차 = 한 줄)를 읽어, 지금 보고 있는 공고의 그룹(group_id)이
지난 몇 년간 언제 공고·모집을 했는지 알려 준다.

합의한 규칙 (공고 이력표 형식 Q1~Q8)
- 같은 group_id를 한 장학으로 본다. 회차 하나가 한 줄이다.
- 기준 날짜는 recruit_start, 없으면 posted_at. 둘 다 없고 recruit_end만 있는 줄은 기준 날짜가 없어 시기를 계산하지 않는다.
- 연중 수시 모집(rolling) 공고는 예년 시기를 계산하지 않고 "연중 수시 모집"으로 알린다.
- 범위는 최근 3년. 데이터에서는 자르지 않고 여기서 거른다.
- 지난 공고가 없으면 "지난 공고 없음".

이 모듈이 더한 규칙
- 올해 줄은 예년이 아니다. 기준 연도(지금 공고의 모집 시작·게시 연도, 없으면 올해)와 같거나 그 뒤인 줄은 뺀다.
  이력표에는 올해 공고가 함께 들어 있다(build_history.py).
- 같은 해에 회차가 둘 이상이면 월 범위로 합치지 않고 연도별로 따로 보여 준다 (3월·9월을 3~9월로 읽으면 틀린다).
- 월 범위는 해마다 한 회차뿐일 때만 만든다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import csv
import logging
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import ValidationError

from app.models import HistoryRow, Scholarship
from app.services.dates import now_kst

log = logging.getLogger("ssa.history")

HISTORY_CSV = Path(__file__).resolve().parents[3] / "data" / "history.csv"
WINDOW_YEARS = 3

Basis = Literal["recruit_start", "posted_at"]
Status = Literal["has_history", "no_history", "rolling"]


@dataclass(frozen=True)
class Round:
    row: HistoryRow
    base_date: date
    basis: Basis


@dataclass(frozen=True)
class Typical:
    """해마다 한 회차뿐일 때의 월 범위."""

    month_from: int
    month_to: int
    years: list[int]


@dataclass(frozen=True)
class HistoryResult:
    status: Status
    reference_year: int
    from_year: int | None
    to_year: int | None
    rounds: list[Round]  # 최신 순
    typical: Typical | None
    multi_round_years: list[int]


def base_of(row: HistoryRow) -> tuple[date, Basis] | None:
    """기준 날짜와 그 출처. recruit_start → posted_at 순서, 둘 다 없으면 None."""
    if row.recruit_start is not None:
        return row.recruit_start, "recruit_start"
    if row.posted_at is not None:
        return row.posted_at, "posted_at"
    return None


def _load_rows() -> tuple[HistoryRow, ...]:
    """DB가 켜져 있으면 DB에서, 아니면 CSV에서 (CSV는 한 번만 읽어 둠)."""
    from app.db.session import db_enabled, get_engine

    if db_enabled():
        try:
            from app.db.repository import read_history

            return tuple(read_history(get_engine()))
        except Exception:
            log.exception("DB에서 이력표를 읽지 못해 파일에서 읽어요")
    return load_history_from_csv()


@lru_cache(maxsize=1)
def load_history_from_csv() -> tuple[HistoryRow, ...]:
    if not HISTORY_CSV.is_file():
        log.warning("이력표 파일이 없어요: %s", HISTORY_CSV)
        return ()
    rows: list[HistoryRow] = []
    with HISTORY_CSV.open(encoding="utf-8-sig", newline="") as fh:
        for no, raw in enumerate(csv.DictReader(fh), start=2):
            try:
                rows.append(HistoryRow(**{k: (v.strip() or None) if v else None for k, v in raw.items()}))
            except ValidationError as exc:
                first = exc.errors()[0]
                log.warning("이력표 %d번째 줄을 건너뛰었어요 (%s: %s)", no, ".".join(map(str, first["loc"])), first["msg"])
    return tuple(rows)


def reference_year(scholarship: Scholarship, today: date | None = None) -> int:
    """지금 공고가 속한 해. 모집 시작 → 게시일 → 올해 순서."""
    if scholarship.recruit_start is not None:
        return scholarship.recruit_start.year
    if scholarship.posted_at is not None:
        return scholarship.posted_at.year
    return (today or now_kst().date()).year


def _typical(rounds: list[Round]) -> tuple[Typical | None, list[int]]:
    by_year: dict[int, list[Round]] = {}
    for r in rounds:
        by_year.setdefault(r.base_date.year, []).append(r)
    multi = sorted(y for y, items in by_year.items() if len(items) > 1)
    if len(by_year) < 2 or multi:
        return None, multi
    months = [items[0].base_date.month for items in by_year.values()]
    return Typical(min(months), max(months), sorted(by_year)), multi


def build_history(scholarship: Scholarship, today: date | None = None) -> HistoryResult:
    ref = reference_year(scholarship, today)
    if scholarship.rolling:
        return HistoryResult("rolling", ref, None, None, [], None, [])

    from_year = ref - WINDOW_YEARS
    rounds: list[Round] = []
    for row in _load_rows():
        if row.group_id != scholarship.group_id:
            continue
        base = base_of(row)
        if base is None:
            continue
        date_, basis = base
        if from_year <= date_.year < ref:
            rounds.append(Round(row, date_, basis))
    rounds.sort(key=lambda r: (r.base_date, r.row.name), reverse=True)

    if not rounds:
        return HistoryResult("no_history", ref, from_year, ref - 1, [], None, [])
    typical, multi = _typical(rounds)
    return HistoryResult("has_history", ref, from_year, ref - 1, rounds, typical, multi)


def describe(result: HistoryResult) -> str:
    """화면에 그대로 쓸 수 있는 한 줄."""
    if result.status == "rolling":
        return "연중 수시 모집"
    if result.status == "no_history":
        return "지난 공고 없음"
    rounds = result.rounds
    if len(rounds) == 1:
        r = rounds[0]
        year = "작년" if r.base_date.year == result.reference_year - 1 else f"{r.base_date.year}년"
        return f"{year} {r.base_date.month}월 {r.base_date.day}일 {_BASIS_LABEL[r.basis]}"
    if result.multi_round_years:
        parts = []
        for year in sorted({r.base_date.year for r in rounds}, reverse=True):
            months = sorted({r.base_date.month for r in rounds if r.base_date.year == year})
            parts.append(f"{year}년 {'·'.join(f'{m}월' for m in months)}")
        return "해마다 여러 번 열렸어요 (" + ", ".join(parts) + ")"
    t = result.typical
    assert t is not None
    span = f"{t.month_from}월" if t.month_from == t.month_to else f"{t.month_from}월~{t.month_to}월"
    if len(t.years) >= WINDOW_YEARS:
        return f"최근 {WINDOW_YEARS}년 모두 {span}에 있었어요"
    years = "·".join(f"{y}년" for y in t.years)
    return f"최근 {WINDOW_YEARS}년 중 {len(t.years)}년({years})은 {span}에 있었어요"


_BASIS_LABEL: dict[str, str] = {"recruit_start": "모집 시작", "posted_at": "공고 게시"}


def list_groups(scholarships: list[Scholarship]) -> list[tuple[str, str, int]]:
    """(묶음 ID, 대표 이름, 지난 공고 수). 이력표와 지금 공고를 함께 본다."""
    names: dict[str, str] = {}
    counts: dict[str, int] = {}
    for row in sorted(_load_rows(), key=lambda r: (base_of(r) or (date.min, ""))[0]):
        names[row.group_id] = row.name
        counts[row.group_id] = counts.get(row.group_id, 0) + 1
    for s in scholarships:
        names.setdefault(s.group_id, s.name)
    return sorted(((g, names[g], counts.get(g, 0)) for g in names), key=lambda item: item[1])
