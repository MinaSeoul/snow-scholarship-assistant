# Pydantic 모델: 공고·학생·판정 결과·피드백 (모든 트랙이 공유)
# 바꾸면 팀원들에게 알리고, 프론트에서 npm run gen:types를 다시 실행해요.
# 담당: ②-A 공고 추출 파이프라인

"""SSA 공유 데이터 모델 (Pydantic v2).

이 파일은 모든 트랙이 함께 씁니다(담당: ②-A).
- 공고 JSON(data/scholarships/**) 검증, seed.py, pipeline/, eval/ 에서 import
- 프론트 타입은 FastAPI OpenAPI → frontend/src/api/types.ts 로 자동 생성 (직접 수정 금지)

바꿀 때 규칙
- PR 설명에 바뀐 필드를 적고 관련 담당자 확인을 받습니다.
- ConditionField(허용 목록)를 늘리면 판정 코드(①)와 같은 PR에서 바꿉니다.
- 바꾼 뒤 프론트에서 `npm run gen:types` 를 다시 실행합니다.

기준 문서: 노션 「공고 데이터 설계」, 「공통 컴포넌트 및 데이터·API 연동 가이드」(②-B)
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator

class _Base(BaseModel):
    # 정의되지 않은 필드가 들어오면 오류 → 오타·임의 필드 추가를 막음
    model_config = ConfigDict(extra="forbid")

def _require_tz(v: Optional[datetime]) -> Optional[datetime]:
    """일정은 한국 시간대(+09:00)를 붙인 ISO 형식만 허용."""
    if v is not None and v.tzinfo is None:
        raise ValueError("시간대가 없습니다. '+09:00'을 붙여 주세요 (예: 2026-03-12T17:00:00+09:00)")
    return v

# ---------------------------------------------------------------------------
# 학생 정보 (5개 영역) — conditions.field 허용 목록과 같은 이름
# ---------------------------------------------------------------------------

Degree = Literal["학부", "대학원"]
EnrollmentStatus = Literal["재학", "휴학", "수료", "졸업"]
SpecialStatus = Literal["다자녀", "국가보훈", "장애", "다문화", "한부모가족", "기초생활수급", "차상위"]
# 가상 학생(VS-0001), 예약된 실제 학생 표기(RS-0001), 실제 학번(숫자 6~10자리). 실제 학번은 포털 연동이 허용된 뒤에 쓴다.
StudentId = Annotated[str, Field(pattern=r"^((VS|RS)-\d{4}|\d{6,10})$")]
College = Literal[
    "문과대학", "이과대학", "공과대학", "생활과학대학", "사회과학대학", "법과대학", "경상대학",
    "음악대학", "약학대학", "미술대학", "글로벌서비스학부", "영어영문학부", "미디어학부", "순헌칼리지",
]
AcademicField = Literal["인문", "자연", "예체능"]

ConditionField = Literal[
    # 1. 학적·성적
    "degree", "enrollment_status", "current_year", "current_semester", "completed_semesters", "college", "department", "majors", "academic_fields",
    "gpa_prev", "gpa_total", "gpa_prev_43", "gpa_total_43", "prev_semester_credits", "current_semester_credits",
    "is_graduating_semester", "admission_type", "program_length_years",
    # 2. 경제 상황·기존 지원
    "income_bracket",
    # 3. 지역·기본 자격
    "birth_date", "nationality", "hometown_region", "residence_region", "housing_type",
    # 4. 특수 자격
    "special_status",
    # 5. 취업·재직·활동
    "employed", "volunteer_hours", "activities",
    # 목록에 없는 조건 → judgeable: false 로 저장
    "other",
]

ScholarshipBenefitType = Literal["등록금", "생활비", "근로", "기타"]


class ScholarshipHistoryItem(_Base):
    scholarship_name: str
    scholarship_id: Optional[str] = Field(default=None, description="이 앱에 있는 공고면 그 id (이름이 같은 공고를 구분할 때 씀)")
    benefit_type: ScholarshipBenefitType
    semester: str = Field(pattern=r"^\d{4}-(1|2)$", examples=["2026-1"])
    amount: Optional[int] = Field(default=None, ge=0, description="수혜 금액(원), 모르면 null")
    currently_receiving: bool = Field(default=False, description="현재 학기 중복 수혜 여부 판정에 사용")

class VirtualStudent(_Base):
    """가상 학생 (data/students/*.json, ②-B).

    null / false / [] 는 서로 다른 의미입니다.
    - null : 정보 미입력 → 판정 시 '정보 부족'
    - false: 확인된 부정값
    - []   : 확인된 '해당 항목 없음'
    """

    # 식별·데모 정보
    student_id: StudentId = Field(examples=["VS-0001"])
    display_name: str
    student_number: Optional[str] = Field(
        default=None, pattern=r"^\d{7}$", examples=["2312345"],
        description="화면·수혜 학생 CSV에 보이는 학번 (시연용 가상 값). 내부 키는 student_id 그대로",
    )
    scenario_description: Optional[str] = None
    demo_only: bool = True
    email: Optional[str] = Field(
        default=None, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
        description="마감 알림 메일을 받는 주소 (포털에서 가져온 학생 이메일). 비어 있으면 메일을 보내지 않는다",
    )

    # 1. 학적·성적
    degree: Optional[Degree] = None
    enrollment_status: Optional[EnrollmentStatus] = Field(default=None, examples=["재학"])
    current_year: Optional[int] = Field(default=None, ge=1, le=6, description="현재 학년")
    current_semester: Optional[int] = Field(default=None, ge=1, le=12)
    completed_semesters: Optional[int] = Field(default=None, ge=0, le=12)
    college: Optional[College] = None
    department: Optional[str] = None
    majors: Optional[list[str]] = None
    academic_fields: Optional[list[AcademicField]] = None
    gpa_prev: Optional[float] = Field(default=None, ge=0, le=4.5, description="직전 학기 평점, 4.5 만점")
    gpa_total: Optional[float] = Field(default=None, ge=0, le=4.5, description="전체 평점, 4.5 만점")
    # 숙명 성적은 4.3 만점이 기본이고 포털이 4.5 만점 환산값도 함께 준다. 공고가 4.3 기준이면 아래 값으로 판정 (환산하지 않음)
    gpa_prev_43: Optional[float] = Field(default=None, ge=0, le=4.3, description="직전 학기 평점, 4.3 만점")
    gpa_total_43: Optional[float] = Field(default=None, ge=0, le=4.3, description="전체 평점, 4.3 만점")
    prev_semester_credits: Optional[float] = Field(default=None, ge=0)
    current_semester_credits: Optional[float] = Field(
        default=None, ge=0, le=40, description="이번 학기 수강 중인 학점 (포털의 현재 수강 강의 학점 합)"
    )
    is_graduating_semester: Optional[bool] = None
    admission_type: Optional[str] = Field(default=None, examples=["신입", "편입"])
    program_length_years: Optional[int] = Field(default=None, ge=1, le=6)

    # 2. 경제 상황·기존 지원
    income_bracket: Optional[int] = Field(
        default=None, ge=0, le=11,
        description="한국장학재단 학자금 지원구간. 11은 정보 없음",
    )
    scholarship_history: Optional[list[ScholarshipHistoryItem]] = None

    # 3. 지역·기본 자격
    birth_date: Optional[date] = Field(
        default=None,
        description="생년월일 (포털 학적). 공고의 나이 조건(만 나이·출생일 범위) 판정에 쓴다. 주민등록번호는 받지 않는다",
    )
    nationality: Optional[str] = None
    hometown_region: Optional[str] = None
    residence_region: Optional[str] = None
    housing_type: Optional[str] = None

    # 4. 특수 자격
    special_status: Optional[list[SpecialStatus]] = None

    # 5. 취업·재직·활동
    employed: Optional[bool] = None
    volunteer_hours: Optional[float] = Field(default=None, ge=0)
    activities: Optional[list[str]] = None


class MockPortalLoginRequest(_Base):
    student_id: StudentId
    password: str = Field(min_length=1)


class MockPortalLoginResponse(_Base):
    student_id: StudentId
    authenticated: bool = True


# ---------------------------------------------------------------------------
# 공고 (data/scholarships/{internal,external}/*.json)
# ---------------------------------------------------------------------------

Source = Literal["internal", "external"]
Category = Literal["성적", "생활", "유학", "근로", "활동", "기타"]
ConditionType = Literal["required", "exclude", "preferred"]
Op = Literal[">=", "<=", "==", "in", "not_in", "bool", "manual", "between"]  # between: value [시작, 끝] (끝값 포함, null이면 그쪽 제한 없음)


class Deadlines(_Base):
    school: Optional[datetime] = Field(default=None, description="교내 제출 마감(교내 추천이 필요한 외부 장학 포함)")
    foundation: Optional[datetime] = Field(default=None, description="재단 접수 마감(없으면 null)")

    _tz = field_validator("school", "foundation")(_require_tz)

class Condition(_Base):
    type: ConditionType
    field: ConditionField
    op: Op
    value: Union[float, int, str, bool, list[str], list[int], None] = None
    unit: Optional[str] = Field(default=None, examples=["4.5 만점", "학점", "시간"])
    exception: Optional[str] = Field(default=None, description="예외 조항(원문 요약)")
    judgeable: bool = Field(description="코드가 판정할 수 있으면 true, 사람이 판단해야 하면 false")
    evidence: str = Field(min_length=1, description="원문 문구(그대로)")
    page: Optional[int] = Field(default=None, ge=1, description="원문 쪽수")
    file: Optional[str] = Field(default=None, description="근거가 있는 원문 파일명(data/raw/.../<ID>/ 안의 이름). 비우면 공고 원문(notice.pdf)")

    @field_validator("judgeable")
    @classmethod
    def _other_is_not_judgeable(cls, v: bool, info: Any) -> bool:
        data = info.data
        if v and (data.get("field") == "other" or data.get("op") == "manual"):
            raise ValueError("field가 other이거나 op가 manual이면 judgeable은 false여야 합니다")
        return v

class DuplicatePolicy(_Base):
    allowed: Optional[bool] = None
    note: Optional[str] = None
    evidence: Optional[str] = None
    page: Optional[int] = None
    file: Optional[str] = None

class Document(_Base):
    name: str
    required: bool = True
    issuer_id: Optional[str] = Field(default=None, description="issuers 발급처 ID. 학생이 직접 쓰는 서류는 null")

class Form(_Base):
    name: str
    required: bool = True
    raw_file: Optional[str] = Field(default=None, description="data/raw/ 안 보관용 원본 경로")
    download_url: Optional[str] = None
    feedback_upload: bool = Field(default=False, description="자기소개서·학업계획서처럼 글을 쓰는 양식만 true")

class EvaluationItem(_Base):
    item: str
    weight: Optional[float] = None


class Interview(_Base):
    required: Optional[bool] = None
    note: Optional[str] = None


class Recommendation(_Base):
    required: Optional[bool] = None
    from_: Optional[str] = Field(default=None, alias="from")

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Essay(_Base):
    """공고 본문에 문항이 직접 적혀 있을 때만 채움 (첨부 양식 속 문항은 추출하지 않음)."""

    title: Optional[str] = None
    prompt: str = Field(description="원문 그대로")
    summary: Optional[str] = Field(
        default=None,
        max_length=60,
        description="문항이 요구하는 내용을 평가 요소 이름처럼 줄인 명사구(원문의 조건은 빼지 않음). 화면의 「이 문항의 평가 요소」 첫 항목으로 쓴다. 없으면 화면이 원문을 줄여 보여 준다",
        examples=["구체적인 학업 계획(석·박사는 연구 계획 포함)"],
    )
    limit: Optional[str] = Field(default=None, examples=["1,000자 이내"])


class Application(_Base):
    method: Optional[Literal["online", "email", "visit", "foundation_site"]] = None
    submit_url: Optional[str] = None
    forms: list[Form] = Field(default_factory=list)
    writing_rules: list[str] = Field(default_factory=list)
    ai_policy: Optional[str] = Field(default=None, description="AI 활용 관련 규정 원문(없으면 null)")
    evaluation: list[EvaluationItem] = Field(default_factory=list)
    interview: Optional[Interview] = None
    recommendation: Optional[Recommendation] = None
    essays: list[Essay] = Field(default_factory=list)


class Review(_Base):
    status: Literal["draft", "approved"] = "draft"
    reviewer: Optional[str] = None
    reviewed_at: Optional[date] = None


ExtraNoteKind = Literal["일정 변경", "제출처·연락처", "제출 서류", "기타"]


class ExtraNote(_Base):
    kind: ExtraNoteKind = "기타"
    text: str = Field(max_length=500)


PostAwardKind = Literal["duplicate", "grade", "leave", "report", "activity"]


class PostAward(_Base):
    kind: PostAwardKind = "activity"
    title: str = Field(max_length=100)
    detail: Optional[str] = Field(default=None, max_length=300)
    evidence: Optional[str] = Field(default=None, max_length=500)
    file: Optional[str] = None
    page: Optional[int] = Field(default=None, ge=1)


class Scholarship(_Base):
    """공고 1건 = JSON 1개. review.status == 'approved' 인 것만 DB에 시드."""

    # 기본 정보
    id: str = Field(pattern=r"^(IN-\d{4}-\d{3,}|EX-[\w-]+|DEMO-[\w-]+)$", examples=["IN-2026-001", "EX-0153"])
    source: Source
    name: str = Field(description="공고명(원문 그대로)")
    group_id: str = Field(description="해마다 이름이 달라도 같은 장학을 묶는 ID")
    organization: str
    category: Category
    quota: Optional[str] = Field(default=None, description="선발 규모(원문 표기 그대로)", examples=["20명 내외", "미정(서류전형)"])
    amount: Optional[str] = Field(default=None, description="지원 금액(원문 그대로 문자열)")
    purpose: Optional[str] = Field(default=None, description="장학 취지. 지원서 피드백 기준")
    evaluation_points: list[str] = Field(default_factory=list, description="평가 요소. 지원서 피드백 기준")

    # 일정
    recruit_start: Optional[datetime] = None
    deadlines: Deadlines = Field(default_factory=Deadlines)
    announce_at: Optional[date] = None
    rolling: bool = Field(default=False, description="연중 수시 모집이면 true (예산 소진 시 마감 등). 마감일은 회계연도 말 등으로 둠")

    # 조건·서류·지원서
    conditions: list[Condition] = Field(default_factory=list)
    duplicate_policy: Optional[DuplicatePolicy] = None
    documents: list[Document] = Field(default_factory=list)
    application: Application = Field(default_factory=Application)

    contact_email: Optional[str] = Field(default=None, description="제출·문의 이메일")
    contact_phone: Optional[str] = Field(default=None, description="문의 전화")
    extra_notes: list[ExtraNote] = Field(default_factory=list, description="기타 확인 사항. 학생 화면과 AI 맥락에 함께 반영")
    post_award: Optional[list[PostAward]] = Field(default=None, description="받은 뒤 지킬 것. null이면 아직 정리하지 않은 공고, 빈 목록이면 없음")
    notice_text: Optional[str] = Field(default=None, description="관리자가 직접 등록한 공고의 본문")

    # 원문·관리
    source_url: Optional[str] = None
    raw_files: list[str] = Field(default_factory=list)
    file_labels: dict[str, str] = Field(default_factory=dict, description="첨부 파일 이름 → 학생 화면에 보일 이름 (관리자가 고친 것만)")
    posted_at: Optional[date] = None
    collected_at: Optional[date] = None
    review: Review = Field(default_factory=Review)

    _tz = field_validator("recruit_start")(_require_tz)


# ---------------------------------------------------------------------------
# 보조 데이터
# ---------------------------------------------------------------------------

class RawMeta(_Base):
    """data/raw/internal/<ID>/meta.json (DB에는 넣지 않음)."""

    id: str
    source_url: Optional[str] = None
    posted_at: Optional[date] = None
    collected_at: Optional[date] = None
    collector: Optional[str] = None
    attachments: list[dict[str, str]] = Field(default_factory=list, description='예: {"file": "공고.pdf", "kind": "공고"}')


class Issuer(_Base):
    """data/issuers.json → issuers 테이블."""

    id: str = Field(examples=["school-cert"])
    document: str
    where: Literal["교내", "외부"]
    how: Optional[str] = None
    url: Optional[str] = None
    lead_days: int = Field(default=0, ge=0, description="발급 소요 영업일")


class HistoryRow(_Base):
    """data/history.csv 한 행 → history 테이블."""

    group_id: str
    name: str
    source: Source
    posted_at: Optional[date] = None
    recruit_start: Optional[date] = None
    recruit_end: Optional[date] = None
    source_url: Optional[str] = None


# ---------------------------------------------------------------------------
# 자격 판정 API (/judge) — ①과 합의한 형식. 라우터가 이 모델을 그대로 씀
# ---------------------------------------------------------------------------

JudgeStatus = Literal["eligible", "needs_check", "ineligible"]  # 지원 가능 / 확인 필요 / 미충족
ReasonResult = Literal["met", "unmet", "missing", "manual"]     # 충족 / 미충족 / 정보 부족 / 사람 판단 필요


class JudgeRequest(_Base):
    student_id: str
    scholarship_id: str


class JudgeEvidence(_Base):
    quote: str = Field(description="공고 원문 문구")
    page: Optional[int] = None
    source_id: Optional[str] = Field(default=None, description="원문 출처(공고 ID 등)")
    file: Optional[str] = Field(default=None, description="근거가 있는 원문 파일명")


class ConditionReason(_Base):
    field: str = Field(description="학생 필드명. 자동 판정 미지원 조건이면 조건 키")
    type: ConditionType = "required"
    label: str = Field(examples=["직전 학기 평점"])
    operator: Optional[str] = Field(default=None, examples=["gte", "in", "eq"])
    required: Any = Field(default=None, description="기준값")
    actual: Any = Field(default=None, description="학생 값")
    result: ReasonResult
    message: str = Field(description="학생에게 보여줄 설명")
    evidence: Optional[JudgeEvidence] = None
    waived: bool = Field(
        default=False,
        description="택일 조건 중 다른 조건을 충족해 최종 판정에서 제외됨. result는 이 조건 자체의 판정 결과를 그대로 둔다",
    )
    check_key: Optional[str] = Field(
        default=None,
        description="정보 부족·직접 확인 조건의 키 (check_items 문구, 같은 문구가 또 나오면 '#2'). PUT /judge/checks에 쓴다. 학생이 확인한 뒤에도 같다",
    )
    checked_by_student: bool = Field(
        default=False,
        description="직접 확인 조건을 학생이 원문을 보고 확인해 result가 met·unmet이 됨 (PUT /judge/checks). 되돌리면 manual로 돌아간다",
    )


class JudgeSummary(_Base):
    met: int = 0
    unmet: int = 0
    missing: int = 0
    manual: int = 0
    waived: int = 0
    total: int = 0
    to_check: int = Field(default=0, description="확인할 항목 수: 필수·제외 조건 중 사람 확인(manual)과 정보 부족(missing) (판정 제외·우대 제외). 목록 정렬에 쓴다")
    auto_cleared: bool = Field(
        default=False,
        description="학생 프로필로 판정한 필수·제외 조건이 1개 이상 있고 모두 충족했으며, 사람 확인 조건만 남았는지 (status는 needs_check)",
    )


class JudgeResult(_Base):
    student_id: str
    scholarship_id: str
    scholarship_name: Optional[str] = Field(default=None, description="화면 표시용 장학금 이름")
    status: JudgeStatus
    label: str = Field(examples=["확인 전"])
    summary: JudgeSummary
    reasons: list[ConditionReason] = Field(default_factory=list)
    missing_fields: list[str] = Field(default_factory=list)
    check_items: list[str] = Field(
        default_factory=list,
        description="확인 필요일 때 더 확인받아야 하는 정보: 사람 확인 조건 이름과 '…정보 없음' (필수·제외 조건, 판정 제외 빼고). 개수는 summary.to_check",
    )

# ---------------------------------------------------------------------------
# 지원서 피드백 (요청 처리 중에만 존재, 저장하지 않음)
# ---------------------------------------------------------------------------

class FeedbackItem(_Base):
    question: str
    answer: str
    chars_with_spaces: Optional[int] = None
    chars_without_spaces: Optional[int] = None
    bytes: Optional[int] = None
    limit: Optional[str] = None
    over_limit: Optional[bool] = None
    feedback: Optional[str] = None


class ApplicationFeedback(_Base):
    scholarship_id: str
    form_name: Literal["자기소개서", "학업계획서"]
    items: list[FeedbackItem] = Field(default_factory=list)
