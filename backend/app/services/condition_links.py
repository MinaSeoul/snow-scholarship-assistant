"""조건 연결표: data/condition_links.json

담당: ① 백엔드·판정
"""
import json
import logging
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Optional, get_args

from pydantic import BaseModel

from app.models import Condition, ConditionField, Scholarship

log = logging.getLogger("ssa.condition_links")
LINKS_PATH = Path(__file__).resolve().parents[3] / "data" / "condition_links.json"
_OPS = {">=", "<=", "==", "in", "not_in", "bool", "between"}


class ConditionLinkError(ValueError):
    pass


class ConditionGroup(BaseModel):
    scholarship_id: str
    condition_indexes: list[int]
    evidences: list[str]
    rule: Literal["any"] = "any"
    rationale: str
    reviewed: bool = False


class ConditionLink(BaseModel):
    scholarship_id: str
    condition_index: int
    evidence: str
    action: Literal["map", "manual"]
    field: Optional[str] = None
    op: Optional[str] = None
    value: Any = None
    exception: Optional[str] = None
    uncertain_values: list[Any] = []
    rationale: str
    reviewed: bool = False


def _payload(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


@lru_cache(maxsize=1)
def load_groups(path: Path = LINKS_PATH) -> dict[str, list[ConditionGroup]]:
    groups: dict[str, list[ConditionGroup]] = {}
    for raw in _payload(path).get("groups", []):
        group = ConditionGroup.model_validate(raw)
        if len(group.condition_indexes) < 2 or len(group.condition_indexes) != len(group.evidences):
            raise ConditionLinkError(f"{group.scholarship_id}: 택일 묶음은 조건 2개 이상, 원문 문구와 같은 개수여야 해요")
        groups.setdefault(group.scholarship_id, []).append(group)
    return groups


def alternative_groups(scholarship: Scholarship) -> list[list[int]]:
    result = []
    for group in load_groups().get(scholarship.id, []):
        indexes = group.condition_indexes
        if all(i < len(scholarship.conditions) and scholarship.conditions[i].evidence == e
               for i, e in zip(indexes, group.evidences)):
            result.append(indexes)
        else:
            log.warning("택일 묶음 건너뜀: %s %s의 원문 문구가 달라요", scholarship.id, indexes)
    return result


@lru_cache(maxsize=1)
def load_links(path: Path = LINKS_PATH) -> dict[tuple[str, int], ConditionLink]:
    payload = _payload(path)
    links: dict[tuple[str, int], ConditionLink] = {}
    for raw in payload.get("links", []):
        link = ConditionLink.model_validate(raw)
        key = (link.scholarship_id, link.condition_index)
        if key in links:
            raise ConditionLinkError(f"연결이 중복됐어요: {key}")
        if link.action == "map":
            if link.field not in get_args(ConditionField) or link.field == "other":
                raise ConditionLinkError(f"{key}: 학생 정보 항목이 아니에요 ({link.field})")
            if link.op not in _OPS:
                raise ConditionLinkError(f"{key}: 지원하지 않는 비교 방식이에요 ({link.op})")
        links[key] = link
    return links


def _apply(cond: Condition, link: ConditionLink) -> Condition:
    if cond.evidence != link.evidence:
        log.warning("연결 건너뜀: %s 조건 %s의 원문 문구가 연결표와 달라요. 연결표를 다시 검수해 주세요",
                    link.scholarship_id, link.condition_index)
        return cond
    if link.action == "manual":
        return cond.model_copy(update={
            "field": "other", "op": "manual", "value": " ".join(cond.evidence.split()), "judgeable": False,
        })
    return cond.model_copy(
        update={
            "field": link.field,
            "op": link.op,
            "value": link.value,
            "exception": link.exception if link.exception is not None else cond.exception,
            "judgeable": True,
        }
    )


def uncertain_values(scholarship: Scholarship) -> dict[int, list[Any]]:
    result = {}
    for (sid, index), link in load_links().items():
        if (sid == scholarship.id and link.uncertain_values and index < len(scholarship.conditions)
                and scholarship.conditions[index].evidence == link.evidence):
            result[index] = link.uncertain_values
    return result


def effective_conditions(scholarship: Scholarship) -> list[Condition]:
    links = load_links()
    return [
        _apply(cond, links[(scholarship.id, index)]) if (scholarship.id, index) in links else cond
        for index, cond in enumerate(scholarship.conditions)
    ]
