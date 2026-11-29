"""/history

공유 모델(models.py)은 바꾸지 않고, 응답 모델은 이 파일에 둔다.

담당: ① 백엔드·판정
"""
import datetime as dt
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.history import Basis, Status, build_history, describe
from app.services.scholarships import get_scholarship

router = APIRouter(prefix="/history", tags=["history"])


class HistoryRound(BaseModel):
    name: str
    source: Literal["internal", "external"]
    date: dt.date = Field(description="시기 계산에 쓴 기준 날짜")
    basis: Basis = Field(description="기준 날짜의 출처. recruit_start(모집 시작) 또는 posted_at(공고 게시)")
    posted_at: Optional[dt.date] = None
    recruit_start: Optional[dt.date] = None
    recruit_end: Optional[dt.date] = None
    source_url: Optional[str] = None


class TypicalMonths(BaseModel):
    month_from: int
    month_to: int
    years: list[int]


class HistoryResponse(BaseModel):
    scholarship_id: str
    group_id: str
    status: Status = Field(description="has_history 지난 공고 있음 / no_history 없음 / rolling 연중 수시 모집")
    message: str = Field(description="화면에 그대로 쓸 수 있는 한 줄")
    reference_year: int = Field(description="지금 공고가 속한 해. 이 해와 그 뒤의 줄은 예년에서 뺌")
    from_year: Optional[int] = Field(default=None, description="계산한 범위의 첫 해(최근 3년)")
    to_year: Optional[int] = None
    typical: Optional[TypicalMonths] = Field(
        default=None, description="해마다 한 회차뿐이고 2년 이상 있을 때의 월 범위. 같은 해에 여러 번이면 null"
    )
    multi_round_years: list[int] = Field(default_factory=list, description="같은 해에 회차가 둘 이상인 해")
    rounds: list[HistoryRound] = Field(default_factory=list, description="지난 회차, 최신 순")


@router.get("", response_model=HistoryResponse)
def read_history(scholarship_id: str) -> HistoryResponse:
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    result = build_history(scholarship)
    return HistoryResponse(
        scholarship_id=scholarship.id,
        group_id=scholarship.group_id,
        status=result.status,
        message=describe(result),
        reference_year=result.reference_year,
        from_year=result.from_year,
        to_year=result.to_year,
        typical=(
            TypicalMonths(month_from=result.typical.month_from, month_to=result.typical.month_to, years=result.typical.years)
            if result.typical
            else None
        ),
        multi_round_years=result.multi_round_years,
        rounds=[
            HistoryRound(
                name=r.row.name,
                source=r.row.source,
                date=r.base_date,
                basis=r.basis,
                posted_at=r.row.posted_at,
                recruit_start=r.row.recruit_start,
                recruit_end=r.row.recruit_end,
                source_url=r.row.source_url,
            )
            for r in result.rounds
        ],
    )
