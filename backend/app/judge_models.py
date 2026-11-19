"""/list, /dday 응답 모델

/judge 응답(JudgeResult)은 모든 트랙이 공유하는 app/models.py에 있어요.
바꾸면 팀원들에게 알리고, 프론트에서 npm run gen:types를 다시 실행해요.

담당: ① 백엔드·판정
"""
from typing import Literal

from pydantic import BaseModel

from app.models import JudgeStatus, JudgeSummary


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
    warnings: list[str] = []        # 읽지 못해 건너뛴 공고 (형식 불일치, 검수 전 등)
