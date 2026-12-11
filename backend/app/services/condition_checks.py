"""학생이 "직접 확인" 조건을 공고 원문을 보고 확인한 결과 (충족 / 충족하지 않음)

코드가 판정하지 못하는 조건(공고 조건의 절반쯤)은 늘 「확인 전」으로 남는다. 학생이 원문을 보고
"충족해요"·"충족하지 않아요"(제외 조건은 "해당하지 않아요"·"해당해요")를 누르면 여기에 저장하고,
판정(judge.judge의 checks)에 반영한다. 그래서 목록·상세·캘린더·알림·챗봇이 모두 같은 판정을 본다.

- 직접 확인(manual) 조건만 받는다. 정보 부족은 프로필(SSA 직접 입력)이나 포털 정보로만 채운다.
- 조건 키는 판정 결과의 check_key (check_items 문구, 같은 문구가 또 나오면 "#2").
  관리자가 조건 문구를 고치면 키가 달라져 확인이 풀린다. 다시 확인하게 하는 쪽이 안전하다.
- 저장은 condition_checks 테이블(시드가 지우지 않음). DB를 쓸 수 없으면 서버 메모리 (재시작하면 사라짐).

담당: ③ SNOWCHAT(목록 상담 버튼) · 판정 반영은 ① 백엔드·판정과 공유
"""
from __future__ import annotations

from typing import Any, Literal

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import JudgeResult
from app.services.dates import now_kst

CheckValue = Literal["met", "unmet"]

_memory: dict[str, dict[str, dict[str, str]]] = {}  # DB가 없을 때만 쓴다


class CheckNotAllowed(ValueError):
    """직접 확인 조건이 아니라서 학생이 확인할 수 없는 키다 (정보 부족·우대·판정 제외·없는 키)."""


def _engine():
    engine = get_engine()
    return engine if engine is not None and db_enabled() else None


def read_all(student_id: str) -> dict[str, dict[str, str]]:
    """공고 ID → {조건 키: met|unmet}. 확인한 적이 없으면 {}."""
    engine = _engine()
    stored = repository.read_condition_checks(engine, student_id) if engine else _memory.get(student_id)
    return {sid: dict(v) for sid, v in (stored or {}).items() if v}


def checks_for(student_id: str, scholarship_id: str) -> dict[str, str]:
    return read_all(student_id).get(scholarship_id, {})


def checkable_keys(base: JudgeResult) -> dict[str, Any]:
    """학생이 확인할 수 있는 조건: checks 없이 판정한 결과에서 직접 확인(manual)인 조건. 키 → ConditionReason."""
    return {
        r.check_key: r for r in base.reasons
        if r.check_key and r.result == "manual" and not r.waived and r.type != "preferred"
    }


def set_check(student_id: str, scholarship_id: str, key: str, value: CheckValue | None, base: JudgeResult) -> dict[str, str]:
    """확인 결과 하나를 저장한다. value가 None이면 되돌린다. base는 checks 없이 판정한 결과 (키 검증용).

    돌려주는 값: 이 공고의 확인 결과 전체.
    """
    if key not in checkable_keys(base):
        raise CheckNotAllowed(key)
    every = read_all(student_id)
    mine = dict(every.get(scholarship_id, {}))
    if value is None:
        mine.pop(key, None)
    else:
        mine[key] = value
    if mine:
        every[scholarship_id] = mine
    else:
        every.pop(scholarship_id, None)

    engine = _engine()
    if engine:
        repository.save_condition_checks(engine, student_id, every, now_kst().isoformat(timespec="seconds"))
    else:
        _memory[student_id] = every
    return mine


def clear_memory() -> None:
    """(테스트용) DB 없이 저장한 확인 결과를 비운다."""
    _memory.clear()
