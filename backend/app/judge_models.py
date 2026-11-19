"""/judge 응답 계약 (판정 상태 3종 + 조건별 결과)

프론트(결과 카드)·챗봇(설명 입력)·eval이 모두 이 형태에 의존해요.
바꾸면 팀원들에게 알리고, 프론트에서 npm run gen:types를 다시 실행해요.

담당: ① 백엔드·판정
"""
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel


class JudgeStatus(str, Enum):
    ELIGIBLE = "eligible"        # 지원 가능(확인된 조건 기준)
    NEEDS_CHECK = "needs_check"  # 확인 필요
    INELIGIBLE = "ineligible"    # 미충족


STATUS_LABELS: dict[JudgeStatus, str] = {
    JudgeStatus.ELIGIBLE: "지원 가능",
    JudgeStatus.NEEDS_CHECK: "확인 필요",
    JudgeStatus.INELIGIBLE: "미충족",
}

ConditionResult = Literal["met", "unmet", "unknown"]
Operator = Literal["eq", "gte", "lte", "in", "not_in"]


class Evidence(BaseModel):
    """공고 원문 근거. 추출 파이프라인(②-A) 결과에서 가져와요."""
    quote: str
    page: int | None = None
    source_id: str | None = None


class ConditionJudgment(BaseModel):
    field: str                  # 학생 필드명 (예: gpa_prev)
    label: str                  # 화면 표시용 (예: 직전 학기 평점)
    operator: Operator
    required: Any               # 공고 기준값
    actual: Any | None = None   # 학생 값. 없으면 null
    result: ConditionResult
    reason: str                 # 한 줄 사유 (코드가 생성, AI 아님)
    evidence: Evidence | None = None


class JudgeSummary(BaseModel):
    met: int
    unmet: int
    unknown: int
    total: int


class JudgeResponse(BaseModel):
    student_id: str
    scholarship_id: str
    scholarship_name: str | None = None
    status: JudgeStatus
    label: str                  # STATUS_LABELS[status]
    summary: JudgeSummary
    conditions: list[ConditionJudgment]
    missing_fields: list[str]   # result == unknown 인 학생 필드 (챗봇 되묻기용)


def aggregate_status(results: list[ConditionResult]) -> JudgeStatus:
    """하나라도 unmet → 미충족, 아니면 하나라도 unknown → 확인 필요, 아니면 지원 가능."""
    if "unmet" in results:
        return JudgeStatus.INELIGIBLE
    if "unknown" in results:
        return JudgeStatus.NEEDS_CHECK
    return JudgeStatus.ELIGIBLE


class DdayInfo(BaseModel):
    deadline: str     # 원본 표기 (YYYY-MM-DD 또는 YYYY-MM-DDTHH:MM, 한국 시간)
    days_left: int    # 달력 기준 남은 일수. 지났으면 음수
    closed: bool      # 마감 시각이 지났으면 true
    label: str        # D-3 / D-DAY / 마감


class DdayResponse(BaseModel):
    scholarship_id: str
    school: DdayInfo | None = None      # 교내 마감
    foundation: DdayInfo | None = None  # 재단 마감


class ListItem(BaseModel):
    scholarship_id: str
    name: str
    source: Literal["internal", "external"]
    deadline_school: str | None = None      # 교내 마감 원본 표기
    deadline_foundation: str | None = None  # 재단 마감 원본 표기
    dday_school: DdayInfo | None = None
    dday_foundation: DdayInfo | None = None
    dday: str | None = None                 # 카드용 대표 라벨: 남은 마감 중 가장 빠른 것, 모두 지났으면 "마감"
    closed: bool                            # 모든 마감이 지났으면 true
    status: JudgeStatus
    label: str
    summary: JudgeSummary
    missing_fields: list[str]


class ListResponse(BaseModel):
    student_id: str
    counts: dict[JudgeStatus, int]  # status 필터 적용 전 전체 기준
    items: list[ListItem]
