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


class ListResponse(BaseModel):
    student_id: str
    counts: dict[JudgeStatus, int]  # status 필터 적용 전 전체 기준
    items: list[ListItem]
    warnings: list[str] = []        # 읽지 못해 건너뛴 공고 (형식 불일치, 검수 전 등)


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


class RecommendedItem(BaseModel):
    """맞춤 목록 위에 보여 줄 추천 공고 한 건. 판정 결과로만 고른다 (코드 판정, AI 호출 없음)."""

    scholarship_id: str
    name: str
    source: Literal["internal", "external"]
    category: str
    amount: str | None = None
    dday: str | None = None
    status: JudgeStatus
    label: str
    matched: list[str] = []   # 학생 조건이 공고 조건과 맞은 것 (판정 메시지 그대로)
    to_check: list[str] = []  # 아직 직접 확인해야 하는 것 (최대 3개)
    personal_match: bool      # 학생 개인 조건(소득·특수 자격·학점 등)이 맞아서 고른 것이면 true, 학제·학적 같은 공통 조건만 맞으면 false


class RecommendedResponse(BaseModel):
    student_id: str
    items: list[RecommendedItem]
