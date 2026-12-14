"""학생 프로필 권한 분리: 포털 연동 항목은 읽기 전용, SSA 자체 입력 항목만 수정

포털에서 오는 학적·성적 등을 학생이 SSA에서 고치면 학교 포털 DB와 SSA DB가 어긋난다 (2차 멘토링 피드백).
그래서 항목을 두 묶음으로 나눈다.
- 포털 연동(PORTAL_FIELDS): 가상 포털(/mock-portal)이 주는 항목과 그 값에서 계산하는 항목. 수정 요청은 거부한다
- SSA 자체 입력(SSA_FIELDS): 포털이 주지 않는 항목 (portal_import.NOT_PROVIDED_BY_PORTAL과 같은 목록)
- 식별 항목(student_id·display_name 등)은 어느 쪽에서도 고치지 않는다

저장한 값은 profile_edits 테이블에 두고(시드가 지우지 않음), mock_portal.get_student가 포털 값 위에 덮어 쓴다.
그래서 판정·목록·알림이 모두 같은 값을 쓴다. 포털과의 갱신 시차·동기화는 범위 밖이다.
DB를 쓸 수 없는 환경에서는 서버 프로세스 메모리에 둔다 (재시작하면 사라짐).

담당: ① 백엔드·판정 / 화면: Profile
"""
from __future__ import annotations

import logging
from typing import Any

from pydantic import ValidationError

from app.db import repository
from app.db.session import db_enabled, get_engine
from app.models import VirtualStudent
from app.services.dates import now_kst
from app.services.portal_import import NOT_PROVIDED_BY_PORTAL

log = logging.getLogger("ssa.profile_edits")

IDENTITY_FIELDS: tuple[str, ...] = ("student_id", "display_name", "student_number", "scenario_description", "demo_only")
SSA_FIELDS: tuple[str, ...] = tuple(NOT_PROVIDED_BY_PORTAL)
PORTAL_FIELDS: tuple[str, ...] = tuple(
    name for name in VirtualStudent.model_fields if name not in IDENTITY_FIELDS and name not in SSA_FIELDS
)

_memory: dict[str, tuple[dict, str]] = {}  # DB가 없을 때만 쓴다


class PortalFieldLocked(ValueError):
    """포털 연동 항목이나 식별 항목을 고치려 했다."""

    def __init__(self, fields: list[str]):
        super().__init__(", ".join(fields))
        self.fields = fields


class ProfileEditError(ValueError):
    """값이 프로필 규칙에 맞지 않거나 없는 항목이다. issues는 (항목, 이유) 목록."""

    def __init__(self, issues: list[tuple[str, str]]):
        super().__init__("; ".join(f"{name}: {why}" for name, why in issues))
        self.issues = issues


def _engine():
    engine = get_engine()
    return engine if engine is not None and db_enabled() else None


def read_edits(student_id: str) -> tuple[dict[str, Any], str | None]:
    """(직접 입력한 항목 → 값, 마지막 수정 시각). 입력한 적이 없으면 ({}, None)."""
    engine = _engine()
    stored = repository.read_profile_edit(engine, student_id) if engine else _memory.get(student_id)
    if stored is None:
        return {}, None
    fields, updated_at = stored
    # 예전에 저장했더라도 지금 SSA 항목이 아닌 것은 쓰지 않는다
    return {k: v for k, v in fields.items() if k in SSA_FIELDS}, updated_at


def _clean(value: Any) -> Any:
    """앞뒤 공백 제거, 빈 문자열은 null(미입력), 목록은 빈 칸·중복 제거."""
    if isinstance(value, str):
        return value.strip() or None
    if isinstance(value, list):
        seen: list[Any] = []
        for item in value:
            item = item.strip() if isinstance(item, str) else item
            if item in ("", None) or item in seen:
                continue
            seen.append(item)
        return seen
    return value


def _merge(student: VirtualStudent, fields: dict[str, Any]) -> VirtualStudent:
    return VirtualStudent.model_validate({**student.model_dump(mode="json"), **fields})


def apply_edits(student: VirtualStudent) -> VirtualStudent:
    """포털 값 위에 SSA 직접 입력 값을 덮어 쓴다. 저장된 값이 규칙에 맞지 않으면 포털 값만 쓴다."""
    fields, _ = read_edits(student.student_id)
    if not fields:
        return student
    try:
        return _merge(student, fields)
    except ValidationError:
        log.exception("저장된 직접 입력 값이 프로필 규칙에 맞지 않아 포털 값만 써요: %s", student.student_id)
        return student


def save_edits(base: VirtualStudent, changes: dict[str, Any]) -> tuple[VirtualStudent, dict[str, Any], str]:
    """SSA 항목만 바꿔 저장한다. 보내지 않은 항목은 그대로 두고, null이나 빈 값은 미입력으로 되돌린다.

    base는 포털 값(직접 입력을 덮어 쓰기 전). 돌려주는 값: (합친 프로필, 직접 입력 항목 전체, 수정 시각).
    포털·식별 항목이 하나라도 있으면 PortalFieldLocked, 없는 항목이나 맞지 않는 값이면 ProfileEditError.
    아무것도 저장하지 않고 거절한다 (일부만 저장하지 않음).
    """
    locked = [name for name in changes if name in PORTAL_FIELDS or name in IDENTITY_FIELDS]
    if locked:
        raise PortalFieldLocked(locked)
    unknown = [name for name in changes if name not in SSA_FIELDS]
    if unknown:
        raise ProfileEditError([(name, "프로필에 없는 항목이에요") for name in unknown])

    stored, _ = read_edits(base.student_id)
    fields = {**stored, **{name: _clean(value) for name, value in changes.items()}}
    try:
        profile = _merge(base, fields)
    except ValidationError as exc:
        issues = [(".".join(str(p) for p in e["loc"]) or "profile", e["msg"]) for e in exc.errors()]
        raise ProfileEditError(issues) from exc
    # 검증을 거친 값(예: "3" → 3)으로 저장한다
    fields = profile.model_dump(mode="json", include=set(fields))

    now = now_kst().isoformat(timespec="seconds")
    engine = _engine()
    if engine:
        repository.save_profile_edit(engine, base.student_id, fields, now)
    else:
        _memory[base.student_id] = (dict(fields), now)
    return profile, fields, now


def clear_memory() -> None:
    """(테스트용) DB 없이 저장한 직접 입력 값을 비운다."""
    _memory.clear()
