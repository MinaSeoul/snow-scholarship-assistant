"""대전제 검사: 공고에 적혀 있지 않지만 모든 교내장학에 적용되는 공통 조건

지금은 정규학기 재학 (일반 학부 1~8학기, 6년제 약학부 1~12학기) 하나다. 규칙의 문구와 근거는
data/prerequisites.json에 있다 (내규 조항 번호는 😎의 내규 규칙표가 나오면 채운다).

- 판정 앞단에서 먼저 검사한다: 지키지 않으면 "미충족", 학기 정보가 없으면 "정보 부족(확인 필요)".
- **지키는 학생에게는 아무것도 더하지 않는다.** 공고의 조건 수·판정 요약이 대전제 때문에 바뀌지 않는다.
- 적용 대상은 교내 공고(source=internal)와 학부생이다. 대학원생 등은 내규를 확인하기 전에는 규칙으로 정하지 않는다.
- 대전제는 공고 조건과 같은 모양(ConditionReason)으로 돌려줘서 /judge, /list, 챗봇 맥락이 그대로 쓴다.
  화면은 evidence.source_id가 "prerequisite:"로 시작하는 이유를 "공통 조건(대전제)"로 구분할 수 있다.

담당: ① 백엔드·판정
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.models import ConditionReason, JudgeEvidence, Scholarship

PREREQUISITES_PATH = Path(__file__).resolve().parents[3] / "data" / "prerequisites.json"
SOURCE_PREFIX = "prerequisite:"


@lru_cache(maxsize=1)
def load_rules() -> tuple[dict, ...]:
    return tuple(json.loads(PREREQUISITES_PATH.read_text(encoding="utf-8"))["rules"])


def _applies(rule: dict, student: Any, scholarship: Scholarship) -> bool:
    target = rule["applies_to"]
    if target.get("source") and scholarship.source != target["source"]:
        return False
    # 학제를 모르면 적용 여부를 정할 수 없어서 검사하지 않는다 (공고 조건의 학제 판정이 따로 정보 부족으로 알린다)
    return not (target.get("degree") and getattr(student, "degree", None) != target["degree"])


def max_semesters(rule: dict, student: Any) -> int:
    """정규학기 상한: 수업 연한(년) × 2. 수업 연한을 모르면 기본값(8)."""
    years = getattr(student, "program_length_years", None)
    if isinstance(years, int) and years > 0:
        return years * rule["semesters_per_program_year"]
    return rule["default_max_semesters"]


def current_semester(student: Any) -> int | None:
    """지금 몇 번째 정규학기인가. 현재 학기를 모르면 이수 학기 + 1."""
    current = getattr(student, "current_semester", None)
    if isinstance(current, int):
        return current
    completed = getattr(student, "completed_semesters", None)
    return completed + 1 if isinstance(completed, int) else None


def _evidence(rule: dict) -> JudgeEvidence:
    return JudgeEvidence(quote=rule["evidence"]["quote"], page=None, source_id=f"{SOURCE_PREFIX}{rule['id']}")


def check_prerequisites(student: Any, scholarship: Scholarship) -> list[ConditionReason]:
    """지키지 않았거나(미충족) 확인할 수 없는(정보 부족) 대전제만 돌려준다. 문제가 없으면 빈 목록."""
    reasons: list[ConditionReason] = []
    for rule in load_rules():
        if not _applies(rule, student, scholarship):
            continue
        limit = max_semesters(rule, student)
        current = current_semester(student)
        label = f"{rule['title']} (대전제)"
        if current is None:
            reasons.append(ConditionReason(
                field="current_semester", type="required", label=label, operator="lte", required=limit,
                actual=None, result="missing",
                message=f"현재 학기 정보가 없어서 정규학기({limit}학기 이내) 대전제를 확인할 수 없어요.",
                evidence=_evidence(rule),
            ))
        elif current > limit:
            reasons.append(ConditionReason(
                field="current_semester", type="required", label=label, operator="lte", required=limit,
                actual=current, result="unmet",
                message=rule["message"].format(max=limit, current=current),
                evidence=_evidence(rule),
            ))
    return reasons
