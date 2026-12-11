"""/list, /dday 응답 모델

/judge 응답(JudgeResult)은 모든 트랙이 공유하는 app/models.py에 있어요.
바꾸면 팀원들에게 알리고, 프론트에서 npm run gen:types를 다시 실행해요.

담당: ① 백엔드·판정
"""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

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
    category: str
    amount: str | None = None
    quota: str | None = None
    rolling: bool = False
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
    check_items: list[str] = []
    last_verified_at: str | None = None     # 장학팀이 마지막으로 확인한 시각 (승인한 적이 없으면 공고 검수일 "YYYY-MM-DD")
    changed_at: str | None = None           # 승인하면서 내용이 바뀐 마지막 시각 (바뀐 적이 없으면 null)


ListSort = Literal["recommended", "deadline"]  # 추천순(상태 → 마감 여부 → …) / 마감 임박순


class ListResponse(BaseModel):
    student_id: str
    counts: dict[JudgeStatus, int]  # status 필터 적용 전 전체 기준
    items: list[ListItem]
    warnings: list[str] = []        # 읽지 못해 건너뛴 공고 (형식 불일치, 검수 전 등)
    # 아래는 목록 화면용. 필터를 주지 않으면 counts와 같고, page를 주지 않으면 전체를 한 번에 보낸다
    filtered_counts: dict[JudgeStatus, int] = {}  # 교내·교외·유형·마감 제외 필터 적용 후, status 필터 적용 전 (상태 탭 숫자)
    categories: list[str] = []      # 전체 공고에 있는 유형 (유형 필터 버튼)
    total: int = 0                  # 모든 필터 적용 후 공고 수 (페이지로 나누기 전)
    page: int | None = None         # 지금 페이지 (1부터). 페이지를 나누지 않았으면 null
    size: int | None = None         # 페이지당 공고 수
    total_pages: int | None = None  # 전체 페이지 수 (공고가 없어도 1)


class IssuerInfo(BaseModel):
    id: str
    where: Literal["교내", "외부"]
    how: str | None = None          # 발급 방법 (예: 증명서 자동발급기, 홈페이지 온라인 발급)
    url: str | None = None
    lead_days: int                  # 발급 소요 영업일


class DocumentItem(BaseModel):
    name: str
    required: bool
    # self: 학생이 직접 준비 / issuer: 발급처 정보가 있음 / unknown_issuer: 발급처 ID는 있는데 발급처 DB에 없음
    kind: Literal["self", "issuer", "unknown_issuer"]
    issuer: IssuerInfo | None = None
    start_by: str | None = None           # 늦어도 이 날(YYYY-MM-DD)에는 발급을 시작해야 해요 (영업일 역산)
    days_until_start: int | None = None   # 오늘부터 start_by까지 남은 일수. 지났으면 음수
    late: bool = False                    # start_by가 지났는데 마감 전이면 true (소요 기간이 남은 기간보다 김)


class DocumentsResponse(BaseModel):
    scholarship_id: str
    basis: Literal["school", "foundation"] | None = None  # 준비 일정 기준으로 쓴 마감 (남은 마감 중 가장 빠른 것)
    basis_deadline: str | None = None
    closed: bool                          # 모든 마감이 지났으면 true
    documents: list[DocumentItem]
    warnings: list[str] = []              # 읽지 못해 건너뛴 발급처 항목


class ConditionCheckRequest(BaseModel):
    """PUT /judge/checks: 학생이 "직접 확인" 조건을 공고 원문을 보고 확인한 결과."""

    model_config = ConfigDict(extra="forbid")

    student_id: str = Field(max_length=40)
    scholarship_id: str = Field(max_length=40)
    key: str = Field(min_length=1, max_length=500, description="조건 키 (판정 결과 reasons[].check_key)")
    value: Literal["met", "unmet"] | None = Field(
        description="met: 필수 조건 충족 / 제외 대상 아님. unmet: 필수 조건 충족 못 함 / 제외 대상에 해당. null: 되돌리기",
    )
