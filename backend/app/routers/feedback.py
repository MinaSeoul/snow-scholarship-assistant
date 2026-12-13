"""/feedback: 지원서 초안 점검과 소재 찾기 대화

POST /feedback/review: 붙여 넣은 초안을 공고의 평가 요소별로 점검 (지원서 점검 챗봇, 프롬프트가 지시한 JSON을 텍스트로 받음).
                       v2: 막연한 문장 구체화 질문(B), 분량 맞추기(C), 글의 구성대로 썼는지(D), 여러 문항 함께 점검(F)
POST /feedback/coach : 깔때기 질문으로 학생 자신의 소재를 끌어내는 대화 (지원서 코치 챗봇, 멀티턴).
                       붙여 넣은 경험 목록이 있으면 그 안에서 맞는 경험을 먼저 추천하고, 끝에 글의 구성을 제안
POST /feedback/draft : 마스터 자소서·경험 목록을 재료로 문항 하나의 초안을 쓴다 (지원서 초안 챗봇, 별도 챗봇).
                       학생이 읽고 고쳐 쓰는 글이며, 문단마다 근거 quote를 서버가 원문과 대조한다. AI 활용 규정 공고는 막는다

- 입력은 붙여넣기만 받는다 (파일 업로드 없음). 초안과 대화는 저장하지 않고, 로그에는 글자 수만 남긴다.
- 개인정보 마스킹은 두 챗봇의 Studio 가드레일 노드가 맡는다 (상담 챗봇과 같은 설정).
- 글자 수는 코드가 센다. 챗봇이 돌려준 근거 문장은 초안에 실제로 있는지 서버가 다시 확인한다.
- 초안은 서버가 문장으로 나눠 번호와 글자 수를 붙여 보낸다. 챗봇은 문장을 번호로만 고르고(B·C),
  서버가 번호를 초안 원문 문장으로 바꾸고 줄인 뒤 길이를 다시 계산한다. AI는 글자 수를 세지 않는다.
- /review·/coach의 챗봇은 지원서를 대신 써 주지 않는다 (대필 금지 규칙은 studio/feedback/의 프롬프트).
  초안 작성은 /draft의 별도 챗봇이 맡고, 학생이 쓴 재료만 쓰며 화면에는 항상 "AI가 쓴 초안" 안내를 함께 보인다.

담당: ③ SNOWCHAT (글자 수 계산 services/text_count.py는 ①)
"""
from __future__ import annotations

import json
import re
from dataclasses import replace
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.routers.chat import ERROR_RESPONSES, ChatTurn
from app.routers.judge import read_dday
from app.routers.scraps import _require_student
from app.services import profile_materials as materials
from app.services.guards import ai_guard
from app.services.experience_file import MAX_FILE_BYTES, ExperienceFileError, convert_experience_file
from app.services.scholarships import get_scholarship
from app.services.text_count import (
    Limit,
    count_text,
    length_after_removing,
    limit_status,
    measure,
    normalize,
    parse_limit,
    split_sentences,
)
from app.snowchat.client import SnowchatClient, SnowchatError, get_settings, get_snowchat_client
from app.snowchat.logs import log_llm_call, new_request_id
from app.snowchat.messages import (
    MAX_EXPERIENCES_CHARS,
    build_application_context,
    build_coach_messages,
    build_draft_messages,
    build_fit_messages,
    build_review_messages,
    evaluation_criteria,
    extra_notes_block,
    format_experiences,
    format_weak_criteria,
    with_extra_notes,
)

router = APIRouter(prefix="/feedback", tags=["feedback"])

CriterionStatus = Literal["충족", "보완 필요", "판단 어려움", "해당 없음", "서류로 평가", "면접으로 평가"]
EXTRA_REVISION = "보완한 소재를 반영해 주세요."
WEAK_STATUSES = ("보완 필요", "판단 어려움")  # 보완 질문에서 코치가 다루는 점검 상태

# 글이 아니라 증빙 서류·면접으로 평가되는 요소. 챗봇이 '판단 어려움'으로 둔 요소만 코드가 이 이름표로 바꾼다
# (챗봇이 충족·보완 필요로 본 요소는 그대로 둔다). 이름표 판정은 코드, 프롬프트는 그대로.
_INTERVIEW_WORDS = ("면접", "인터뷰", "구술")
_DOCUMENT_WORDS = (
    "성적", "학점", "평점", "gpa", "석차", "등수", "소득", "분위", "가계", "재산", "기초생활", "차상위",
    "수상", "자격증", "자격", "어학", "토익", "toeic", "토플", "toefl", "봉사 시간", "봉사시간", "출석", "증빙", "서류", "추천서",
)
_PROOF_ADVICE = {
    "서류로 평가": "지원서 글보다 제출 서류(증명서·증빙)로 평가되는 요소예요. 서류를 빠짐없이 챙겨 주세요.",
    "면접으로 평가": "지원서 글보다 면접에서 평가되는 요소예요.",
}


def _proof_status(criterion: str) -> str | None:
    """평가 요소 이름으로 '서류로 평가'·'면접으로 평가'를 정한다. 해당 없으면 None."""
    name = criterion.lower()
    if any(w in name for w in _INTERVIEW_WORDS):
        return "면접으로 평가"
    if any(w in name for w in _DOCUMENT_WORDS):
        return "서류로 평가"
    return None
NOT_CONFIGURED = (503, "지원서 AI 기능이 아직 준비되지 않았어요. 평가 요소를 보며 직접 점검해 주세요.")
# 크레딧이 떨어졌거나 AI 서버가 점검 중일 때: 상담용 문구("판정 결과 참고")가 아니라 지원서 기능에 맞는 안내
UNAVAILABLE_KINDS = ("no_credits", "maintenance")
UNAVAILABLE = (503, "지원서 AI 기능을 지금은 이용할 수 없어요. 직접 작성하거나 잠시 뒤 다시 시도해 주세요.")


# ---------- 요청·응답 ----------

class OtherAnswer(BaseModel):
    essay_index: int = Field(ge=0)
    draft: str = Field(min_length=1, max_length=6000)


class ReviewRequest(BaseModel):
    scholarship_id: str
    essay_index: int | None = Field(default=None, ge=0, description="공고 문항 번호(0부터). 문항이 없는 공고는 비움")
    draft: str = Field(min_length=1, max_length=6000, description="학생이 직접 쓴 초안. 저장하지 않음")
    limit_override: str | None = Field(
        default=None, max_length=40,
        description="공고 데이터에 분량이 없을 때 학생이 양식에서 보고 넣은 분량 (예: 1,000자 이내, 2000byte). 공고 분량이 있으면 무시",
    )
    plan: str | None = Field(default=None, max_length=3000, description="소재 찾기에서 받은 소재 메모·글의 구성 (D)")
    other_answers: list[OtherAnswer] = Field(default_factory=list, max_length=8, description="같은 공고 다른 문항의 초안 (F)")


class TextCountInfo(BaseModel):
    chars_with_spaces: int
    chars_without_spaces: int
    bytes_cp949: int = Field(description="한글 2바이트(CP949) 기준 바이트 수")
    limit: str | None = Field(default=None, description="분량 표현 그대로 (공고 원문 또는 학생 입력)")
    limit_source: Literal["공고", "직접 입력", "합계 배분", "기본 목표"] | None = None
    limit_unit: Literal["chars", "bytes"] | None = Field(default=None, description="chars: 공백 포함 글자 수 기준, bytes: CP949 바이트 기준")
    limit_status: Literal["over", "under", "ok"] | None = Field(default=None, description="제한을 읽을 수 없으면 null")


class CriterionFeedback(BaseModel):
    criterion: str = Field(description="공고 평가 요소 이름 그대로")
    status: CriterionStatus
    evidence: str | None = Field(default=None, description="초안에서 그대로 옮긴 문장. 초안에 없으면 서버가 null로 바꿈")
    advice: str | None = Field(default=None, description="보완 방향 (고쳐 쓴 문장 아님)")


class QuestionFit(BaseModel):
    status: Literal["충족", "보완 필요"]
    advice: str | None = None


class VagueSentence(BaseModel):
    sentence: str = Field(description="초안 원문 문장 (서버가 번호로 찾아 넣음)")
    chars: int
    question: str = Field(description="이 문장을 구체적으로 만들 질문 (고쳐 쓴 문장 아님)")


class TrimCandidate(BaseModel):
    sentence: str
    chars: int
    reason: str | None = None


class ExpandHint(BaseModel):
    target: str = Field(description="더 보여 줄 평가 요소 이름 또는 '문항'")
    advice: str


class LengthFix(BaseModel):
    status: Literal["over", "under"]
    current: int = Field(description="지금 길이 (limit_unit 단위)")
    target: int = Field(description="넘침이면 최대, 모자람이면 최소")
    unit: Literal["chars", "bytes"]
    trim: list[TrimCandidate] = Field(default_factory=list, description="넘칠 때 줄일 후보 문장")
    after_trim: int | None = Field(default=None, description="후보 문장을 모두 뺐을 때 길이 (코드 계산)")
    after_trim_status: Literal["over", "under", "ok"] | None = None
    expand: list[ExpandHint] = Field(default_factory=list, description="모자랄 때 더 보여 줄 곳")


class PlanStep(BaseModel):
    step: str = Field(description="글의 구성 단계 이름")
    status: Literal["있음", "약함", "없음"]
    advice: str | None = None


class CrossIssue(BaseModel):
    type: Literal["중복", "불일치", "빠짐"]
    essays: list[int] = Field(description="관련 문항 번호(0부터)")
    detail: str


class ReviewResponse(BaseModel):
    request_id: str
    scholarship_id: str
    essay_index: int | None
    count: TextCountInfo
    summary: str
    question_fit: QuestionFit | None = Field(default=None, description="문항이 묻는 것에 답했는지. 문항이 없으면 null")
    question_summary: str | None = Field(default=None, description="문항이 요구하는 내용을 짧게 줄인 이름(평가 요소 목록에 한 항목으로 보여 줌). 문항이 없으면 null")
    criteria: list[CriterionFeedback]
    vague: list[VagueSentence] = Field(default_factory=list, description="막연한 문장과 구체화 질문 (B)")
    length_fix: LengthFix | None = Field(default=None, description="분량이 넘치거나 모자랄 때 (C)")
    plan_check: list[PlanStep] = Field(default_factory=list, description="글의 구성 단계별로 초안에 있는지 (D, plan을 보냈을 때)")
    cross_check: list[CrossIssue] = Field(default_factory=list, description="여러 문항 사이 중복·불일치·빠짐 (F, other_answers를 보냈을 때)")
    credits: float | None = None
    elapsed_ms: int


class WeakCriterion(BaseModel):
    """점검 응답의 criteria 한 항목. 화면이 점검 결과에서 그대로 옮겨 보낸다(서버는 점검 결과를 저장하지 않는다)."""

    criterion: str = Field(min_length=1, max_length=120, description="평가 요소 이름 (점검 응답의 criterion 그대로)")
    status: CriterionStatus = Field(default="보완 필요", description="점검 응답의 status. 보완 필요·판단 어려움만 코치에 전달하고 나머지는 뺀다")
    advice: str | None = Field(default=None, max_length=300, description="점검 응답의 advice (보완 방향)")


class CoachRequest(BaseModel):
    scholarship_id: str
    essay_index: int | None = Field(default=None, ge=0, description="scope가 essay일 때 문항 번호(0부터). 비우면 첫 문항")
    scope: Literal["essay", "all"] = Field(default="essay", description="essay: 문항 하나 깊이 파기, all: 지원서 전체 소재 배분")
    carry_over: str | None = Field(default=None, max_length=2000, description="「전체」에서 이 문항에 배분된 소재 (scope가 essay일 때)")
    message: str = Field(min_length=1, max_length=3000, description="학생 답 또는 문단 쓰기 단계의 문단")
    experiences: str | None = Field(
        default=None, max_length=MAX_EXPERIENCES_CHARS,
        description="학생이 붙여 넣은 경험 목록(엑셀·시트 복사 또는 텍스트 나열). 저장하지 않음. 대화마다 같이 보냄",
    )
    other_materials: str | None = Field(
        default=None, max_length=3000,
        description="이미 다른 문항에 나눈 소재(줄마다 '- 문항 N (제목): 소재 요약'). 코치가 같은 경험을 겹쳐 고르지 않게 [다른 문항 소재]로 전달",
    )
    history: list[ChatTurn] = Field(default_factory=list, max_length=40, description="이전 대화 (오래된 것부터)")
    weak_criteria: list[WeakCriterion] | None = Field(
        default=None, max_length=12,
        description="점검 뒤 보완 질문: 점검 응답의 criteria. 보내면(빈 목록도) 「보완 질문」 대화가 되고 보완 필요·판단 어려움만 코치에 간다. "
                    "scope가 essay일 때만, 작성 도우미 챗봇이 연결돼 있을 때만 쓸 수 있다",
    )
    current_draft: str | None = Field(
        default=None, max_length=6000,
        description="편집기의 지금 글. 학생이 대화 도중 직접 고칠 수 있으니 **요청마다 최신 글을 같이** 보내면 코치가 그 글을 읽고 이어 간다"
                    "(이미 쓴 내용을 다시 묻지 않고, 얇은 경험을 짚어 묻는다). 작성 도우미 챗봇이 연결돼 있을 때만 전달된다. 저장하지 않음",
    )


class ExperienceFileResponse(BaseModel):
    text: str = Field(description="경험 목록 텍스트. 표는 한 행이 '칸 | 칸' 한 줄")
    truncated: bool = Field(description="4,000자를 넘어 뒤를 잘랐으면 true")
    kind: str = Field(description="읽은 형식 (xlsx, csv, md, txt, docx, pdf 등)")


class CoachResponse(BaseModel):
    request_id: str
    answer: str
    credits: float | None = None
    elapsed_ms: int


class EssayDraftRequest(BaseModel):
    scholarship_id: str
    essay_index: int | None = Field(default=None, ge=0, description="공고 문항 번호(0부터). 비우면 첫 문항. 문항이 없는 공고는 422")
    student_id: str | None = Field(default=None, description="주면 프로필의 마스터 자소서를 불러와 재료로 쓴다. 비우면 경험 목록만 쓴다")
    exclude_items: list[str] = Field(default_factory=list, max_length=5, description="이 공고에서 뺄 마스터 자소서 항목 id (growth, experience, economic, study_plan, career)")
    experiences: str | None = Field(
        default=None, max_length=MAX_EXPERIENCES_CHARS,
        description="화면이 합친 경험 목록(프로필 이력 중 뺀 것 제외 + 이 공고에서 더한 경험). 저장하지 않음",
    )
    memo: str | None = Field(default=None, max_length=300, description="이번 초안에서 강조하고 싶은 점 (선택)")
    limit_override: str | None = Field(default=None, max_length=40, description="공고에 분량이 없을 때 학생이 입력한 분량. 공고 분량이 있으면 무시")
    plan: str | None = Field(
        default=None, max_length=3000,
        description="소재 찾기에서 정리한 소재 메모·글의 구성(또는 전체 소재 배분). 있으면 초안이 그 소재를 중심으로 쓴다. 저장하지 않음",
    )
    other_drafts: list[str] = Field(
        default_factory=list, max_length=8,
        description="같은 지원서의 다른 문항에 이미 쓴 글(편집기 글 또는 받은 초안). 같은 경험을 되풀이하지 않게 AI에 알린다. 저장하지 않음",
    )
    current_draft: str | None = Field(
        default=None, max_length=6000,
        description="채팅으로 고칠 때 편집기의 지금 글. revision과 함께 줘야 하고, 있으면 처음부터 다시 쓰지 않고 이 글을 고친다. 저장하지 않음",
    )
    revision: str | None = Field(default=None, max_length=500, description="채팅으로 한 수정 요청 (예: 둘째 문단을 더 짧게). current_draft와 함께")
    extra_materials: str | None = Field(
        default=None, max_length=2000,
        description="점검 뒤 코치와의 보완 질문에서 학생이 새로 말한 소재(코치가 정리한 「소재 보완」 줄: 「- 문항 N (제목): 요약 → 평가 요소 이름」). "
                    "current_draft와 함께 주면 그 글의 해당 부분만 고치고(revision을 비우면 「보완한 소재를 반영해 주세요」), 없으면 처음 초안에 반영한다. 저장하지 않음",
    )


class EssayDraftSource(BaseModel):
    source: str = Field(description="마스터 자소서 항목 id 또는 list(경험 목록)")
    label: str = Field(description="화면에 보일 이름 (항목 제목 또는 '경험 목록')")
    quote: str = Field(description="재료에서 그대로 옮긴 구간. 서버가 원문에 있는지 확인한 것만 남음")


class EssayDraftParagraph(BaseModel):
    text: str
    shows: str | None = Field(default=None, description="이 문단이 보여 주는 평가 요소 이름 또는 '문항'")
    sources: list[EssayDraftSource]
    status: Literal["ok", "no_source", "check_numbers"] = Field(
        description="no_source: 확인된 근거가 없음, check_numbers: 글 속 숫자가 근거에 없음, ok: 이상 없음"
    )
    unverified_numbers: list[str] = Field(default_factory=list, description="status가 check_numbers일 때 근거에서 찾지 못한 숫자")


class EssayDraftUnfilled(BaseModel):
    topic: str = Field(description="학생 재료에 없어서 쓰지 못한 문항·평가 요소")
    ask: str = Field(description="학생이 직접 채우면 좋을 내용의 방향")


class EssayDraftResponse(BaseModel):
    request_id: str | None = None
    scholarship_id: str
    essay_index: int | None
    blocked: bool = Field(default=False, description="AI 활용 규정이 있는 공고라서 쓰지 않음. reason을 보여 주세요")
    reason: str | None = None
    text: str = Field(default="", description="문단을 빈 줄로 이은 초안. 학생이 검토·수정할 글")
    paragraphs: list[EssayDraftParagraph] = Field(default_factory=list)
    unfilled: list[EssayDraftUnfilled] = Field(default_factory=list)
    count: TextCountInfo | None = Field(default=None, description="초안 글자 수와 분량 판정 (코드 계산)")
    length_note: str | None = Field(default=None, description="분량을 못 맞췄을 때 숫자와 함께 학생에게 보여 줄 문장")
    retried: bool = Field(default=False, description="분량 때문에 한 번 다시 썼음")
    notice: str = "AI가 쓴 초안이에요. 직접 읽고 고쳐서 쓰세요. 사실과 다른 부분이 없는지 꼭 확인해 주세요."
    credits: float | None = None
    elapsed_ms: int = 0


class FitRequest(BaseModel):
    """내 자료가 이 공고의 평가 요소에 얼마나 맞는지 본다. 글을 쓰지 않는다."""

    scholarship_id: str
    student_id: str | None = Field(default=None, description="프로필 마스터 자소서를 재료로 쓸 학생 (없으면 경험 목록만)")
    exclude_items: list[str] = Field(default_factory=list, max_length=20, description="재료에서 뺄 마스터 자소서 항목 id")
    experiences: str | None = Field(default=None, max_length=MAX_EXPERIENCES_CHARS, description="경험 목록 (화면이 합친 텍스트)")


class FitEvidence(BaseModel):
    source: str = Field(description="근거가 있는 재료: 마스터 자소서 항목 id 또는 list(경험 목록)")
    label: str
    quote: str = Field(description="재료에 실제로 있는 문장 그대로 (서버가 확인함)")


class FitCriterion(BaseModel):
    name: str = Field(description="공고의 평가 요소 이름 그대로")
    level: str = Field(description="enough(충분) | partial(부분) | lacking(부족) | unverified(근거를 확인하지 못함)")
    why: str = ""
    evidence: list[FitEvidence] = []
    ask: str = Field(default="", description="보강하려면 학생에게 물을 한 가지")


class FitResponse(BaseModel):
    request_id: str | None = None
    scholarship_id: str
    blocked: bool = False
    reason: str | None = None
    criteria: list[FitCriterion] = []
    overall: str = ""
    credits: float | None = None
    elapsed_ms: int = 0


# ---------- 공통 ----------

def _load(scholarship_id: str, essay_index: int | None, default_first: bool = True):
    """공고와 문항을 읽는다. default_first면 문항 번호가 없을 때 첫 문항으로 (지원서 전체 범위는 False)."""
    scholarship = get_scholarship(scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    essays = scholarship.application.essays if scholarship.application else []
    if essay_index is not None and essay_index >= len(essays):
        raise HTTPException(status_code=422, detail="이 공고에 없는 문항이에요.")
    if essay_index is None and essays and default_first:
        essay_index = 0
    return scholarship, essays, essay_index


def get_draft_client(default: SnowchatClient = Depends(get_snowchat_client)) -> SnowchatClient:
    """초안 챗봇용 클라이언트. SNOWCHAT_DRAFT_API_KEY가 있으면 그 키로, 없으면 다른 챗봇과 같은 키로 부른다.

    초안 챗봇이 SNOWCHAT_API_KEY 계정과 다른 계정에 있으면 그 키로는 챗봇이 보이지 않아 404가 난다.
    """
    settings = get_settings()
    if not settings.snowchat_draft_api_key:
        return default
    return SnowchatClient(settings.snowchat_draft_api_key, settings.snowchat_base_url, settings.snowchat_timeout_seconds)


def coach_uses_workspace(settings=None) -> bool:
    """소재 찾기 요청을 작성 도우미 챗봇(분류 → 소재 코치 / 초안)으로 보내는지. 코치 챗봇 ID가 초안 챗봇 ID와 같을 때다.

    같으면 머리 줄·보완 질문을 쓰고 초안 챗봇이 있는 계정의 키로 부른다. 다르면 옛 코치 챗봇 방식 그대로다.
    """
    settings = settings or get_settings()
    coach_id = (settings.snowchat_coach_chatbot_id or "").strip()
    return bool(coach_id) and coach_id == (settings.snowchat_draft_chatbot_id or "").strip()


def get_coach_client(default: SnowchatClient = Depends(get_snowchat_client)) -> SnowchatClient:
    """소재 찾기용 클라이언트. 작성 도우미 챗봇(초안 챗봇과 같은 ID)으로 보낼 때는 초안 챗봇의 키를 쓴다."""
    return get_draft_client(default) if coach_uses_workspace() else default


def _call(client: SnowchatClient, bot_id: str | None, feature: str, scholarship_id: str, messages: list[dict[str, str]]):
    if not bot_id:
        raise HTTPException(status_code=NOT_CONFIGURED[0], detail=NOT_CONFIGURED[1])
    request_id = new_request_id()
    log = dict(
        request_id=request_id, feature=feature, bot_id=bot_id, scholarship_id=scholarship_id, status=None,
        turns=len(messages), input_chars=sum(len(m["content"]) for m in messages),
    )
    try:
        result = client.chat(bot_id, messages)
    except SnowchatError as exc:
        log_llm_call(**log, output_chars=0, credits=None, elapsed_ms=None, http_status=exc.http_status, error=exc.kind)
        status_code, detail = ERROR_RESPONSES.get(exc.kind, (502, "AI 응답을 받지 못했어요."))
        if exc.kind == "not_configured":
            status_code, detail = NOT_CONFIGURED
        elif exc.kind in UNAVAILABLE_KINDS:
            status_code, detail = UNAVAILABLE
        headers = {"Retry-After": str(exc.retry_after)} if exc.retry_after is not None else None
        raise HTTPException(status_code=status_code, detail=detail, headers=headers) from exc
    log_llm_call(
        **log, output_chars=len(result.content), credits=result.credits,
        elapsed_ms=result.elapsed_ms, http_status=result.http_status, finish_reason=result.finish_reason,
    )
    return request_id, result


def _squash(text: str) -> str:
    """공백·줄바꿈 차이를 무시하고 비교하려고 모든 공백을 지운다."""
    return re.sub(r"\s+", "", text)


def _load_json_object(text: str) -> dict:
    """답에서 { … } 부분만 꺼내 dict로. 코드 블록 표시나 앞뒤 설명은 무시한다."""
    s = text.strip()
    if s.startswith("```"):
        s = s.strip("`").removeprefix("json").strip()
    start, end = s.find("{"), s.rfind("}")
    if start < 0 or end < 0:
        raise ValueError("JSON 객체가 없어요")
    data = json.loads(s[start : end + 1])
    if not isinstance(data, dict):
        raise ValueError("JSON 객체가 아니에요")
    return data


def _unwrap(data: dict) -> dict:
    """Studio JSON 출력의 스키마 필드 때문에 한 겹 감싸져 와도 읽는다.

    - {"result": "{\\"summary\\": …}"}: 문자열 필드 안에 JSON이 들어 있는 경우 (스키마 필드를 string 하나로 둔 경우)
    - {"summary": …, "question_fit": "{…}", "criteria": "[…]"}: 하위 값이 JSON 문자열인 경우
    """
    if "summary" not in data:
        for value in data.values():
            if isinstance(value, dict) and "summary" in value:
                data = value
                break
            if isinstance(value, str) and "summary" in value:
                try:
                    inner = _load_json_object(value)
                except (ValueError, json.JSONDecodeError):
                    continue
                if "summary" in inner:
                    data = inner
                    break
    for key in ("question_fit", "criteria"):
        value = data.get(key)
        if isinstance(value, str) and value.strip()[:1] in ("{", "["):
            try:
                data[key] = json.loads(value)
            except json.JSONDecodeError:
                pass
    return data


def _text(value, limit: int = 300) -> str | None:
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else None


def _sentence_no(value, total: int) -> int | None:
    try:
        no = int(value)
    except (TypeError, ValueError):
        return None
    return no if 1 <= no <= total else None


def _missing_criterion(criterion: str) -> dict:
    proof = _proof_status(criterion)
    return {"criterion": criterion, "status": proof or "판단 어려움", "evidence": None, "advice": _PROOF_ADVICE[proof] if proof else None}


def parse_review(
    content: str,
    criteria: list[str],
    draft: str,
    has_question: bool,
    sentences: list[str] | None = None,
    length_state: str | None = None,
    has_plan: bool = False,
    essay_indexes: set[int] | None = None,
) -> dict:
    """챗봇 JSON을 검증해서 화면에 줄 모양으로 맞춘다. 읽을 수 없으면 ValueError.

    v2 항목은 서버가 보낸 조건에서만 받는다: 문장 번호는 sentences 범위 안만, 줄일 후보(trim)는 넘칠 때만,
    더 보여 줄 곳(expand)은 모자랄 때만, plan_check는 plan을 보냈을 때만, cross_check는 여러 문항일 때만.
    아래 dict의 vague·trim은 문장 번호(no)로 돌려주고, 원문 문장과 길이 계산은 review()가 한다.

    - 평가 요소는 공고에 있는 이름만 남기고, 빠진 요소는 '판단 어려움'으로 채운다 (공고 순서대로)
    - 이 문항이 묻는 것과 관계없는 요소는 챗봇이 '해당 없음'으로 답한다 (공고의 평가 요소는 문항별이 아니라 공고 전체의 목록이라서).
    - '판단 어려움' 중 성적·소득·수상처럼 서류로, 면접으로 평가되는 요소는 '서류로 평가'·'면접으로 평가'로 바꾼다.
    - 근거 문장이 초안에 그대로 없으면 null로 바꾼다 (지어낸 인용을 화면에 보이지 않게).
    - 텍스트 출력, JSON 출력(스키마 필드로 감싼 모양) 모두 읽는다.
    """
    data = _unwrap(_load_json_object(content))

    draft_key = _squash(draft)
    by_name: dict[str, dict] = {}
    for item in data.get("criteria") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("criterion") or "").strip()
        match = next((c for c in criteria if _squash(c) == _squash(name)), None)
        if match is None or match in by_name:
            continue
        status = item.get("status") if item.get("status") in ("충족", "보완 필요", "판단 어려움", "해당 없음") else "판단 어려움"
        evidence = item.get("evidence")
        if not isinstance(evidence, str) or not evidence.strip() or _squash(evidence.strip('"“”')) not in draft_key:
            evidence = None
        advice = item.get("advice") if isinstance(item.get("advice"), str) and item.get("advice").strip() else None
        proof = _proof_status(match) if status == "판단 어려움" else None
        if proof:
            status, advice = proof, advice or _PROOF_ADVICE[proof]
        by_name[match] = {"criterion": match, "status": status, "evidence": evidence, "advice": advice}
    # 챗봇이 평가 요소를 하나도 돌려주지 않았으면(가드레일 Fail 고정 응답 등) 채우지 않고 총평만 보여 준다
    rows = (
        [by_name.get(c) or _missing_criterion(c) for c in criteria]
        if by_name
        else []
    )

    fit = None
    qf = data.get("question_fit")
    if has_question and isinstance(qf, dict) and qf.get("status") in ("충족", "보완 필요"):
        fit = {"status": qf["status"], "advice": qf.get("advice") if isinstance(qf.get("advice"), str) else None}

    question_summary = _text(data.get("question_summary"), 40) if has_question else None

    summary = data.get("summary")
    if not isinstance(summary, str) or not summary.strip():
        raise ValueError("summary가 없어요")

    total = len(sentences or [])
    vague, seen = [], set()
    for item in data.get("vague") or []:
        if not isinstance(item, dict):
            continue
        no, question = _sentence_no(item.get("no"), total), _text(item.get("question"), 200)
        if no and question and no not in seen:
            seen.add(no)
            vague.append({"no": no, "question": question})
    vague = vague[:3]

    trim, expand = [], []
    if length_state == "over":
        seen = set()
        for item in data.get("trim") or []:
            if not isinstance(item, dict):
                continue
            no = _sentence_no(item.get("no"), total)
            if no and no not in seen:
                seen.add(no)
                trim.append({"no": no, "reason": _text(item.get("reason"), 150)})
        trim = trim[:5]
    if length_state == "under":
        for item in data.get("expand") or []:
            if not isinstance(item, dict):
                continue
            target, advice = _text(item.get("target"), 60), _text(item.get("advice"), 200)
            match = next((c for c in criteria if target and _squash(c) == _squash(target)), None)
            if advice and (match or target == "문항"):
                expand.append({"target": match or "문항", "advice": advice})
        expand = expand[:2]

    plan_check = []
    if has_plan:
        for item in data.get("plan_check") or []:
            if isinstance(item, dict) and item.get("status") in ("있음", "약함", "없음") and _text(item.get("step"), 40):
                plan_check.append({"step": _text(item.get("step"), 40), "status": item["status"], "advice": _text(item.get("advice"), 200)})
        plan_check = plan_check[:5]

    cross_check = []
    if essay_indexes and len(essay_indexes) > 1:
        for item in data.get("cross_check") or []:
            if not isinstance(item, dict) or item.get("type") not in ("중복", "불일치", "빠짐"):
                continue
            idx = sorted({i for i in (item.get("essays") or []) if isinstance(i, int) and i in essay_indexes})
            detail = _text(item.get("detail"), 200)
            if idx and detail:
                cross_check.append({"type": item["type"], "essays": idx, "detail": detail})
        cross_check = cross_check[:4]

    return {
        "summary": summary.strip(), "question_fit": fit, "question_summary": question_summary or None, "criteria": rows,
        "vague": vague, "trim": trim, "expand": expand, "plan_check": plan_check, "cross_check": cross_check,
    }


_DIGITS = re.compile(r"\d+")
_THOUSANDS = re.compile(r"(?<=\d),(?=\d{3}(?!\d))")


def _numbers(text: str, with_shown: bool = False):
    """글 속 숫자 묶음. 2025.03~12는 2025·03·12로, 3월과 03은 같은 수로, 1,000과 1000도 같은 수로 본다.
    묶음 전체로 비교하므로 지어낸 5가 근거의 2025 안에 들어 있다고 통과시키지 않는다."""
    found = _DIGITS.findall(_THOUSANDS.sub("", text))
    return [(s, str(int(s))) for s in found] if with_shown else {str(int(s)) for s in found}


AI_POLICY_BLOCK = "이 공고는 AI 활용 규정이 있어서 지원서를 직접 써야 해요."


SHRINK_RATIO = 0.6  # 수정한 글이 이전 글의 이 비율보다 짧으면 학생에게 알린다


def _blocked_reason(data: dict) -> str | None:
    if data.get("blocked") is True:
        return _text(data.get("reason"), 200) or AI_POLICY_BLOCK
    return None


def _keep_quotes(items, squashed: dict[str, str], labels: dict[str, str], limit: int) -> list[dict]:
    """챗봇이 낸 근거 중 재료에 실제로 있는 것만 남긴다. from이 틀려도 다른 재료에 있으면 출처를 고친다. 4자 미만은 근거로 치지 않는다."""
    kept, seen = [], set()
    for src in items or []:
        if not isinstance(src, dict):
            continue
        quote = str(src.get("quote") or "").strip().strip('"“”')
        key = _squash(quote)
        if len(key) < 4:
            continue
        origin = str(src.get("from") or "").strip().lower()
        candidates = ([origin] if origin in squashed else []) + [c for c in squashed if c != origin]
        found = next((c for c in candidates if key in squashed[c]), None)
        if found is None or (found, key) in seen:
            continue
        seen.add((found, key))
        kept.append({"source": found, "label": labels.get(found, found), "quote": quote})
    return kept[:limit]


# 초안 본문에 들어오면 안 되는 문장: 재료나 AI의 사정, 학생에게 하는 지시. 본문은 학생이 쓴 글이어야 한다 (프롬프트 규칙 10-1).
# 말끝(「~하고자 합니다」)이 아니라 글이 자기 자신·재료를 말하는 표현만 본다. 걸린 문장은 본문에서 뺀다.
_META_SENTENCE = re.compile(
    r"이 글에\s*(?:는\s*)?(?:아직\s*)?(?:담기|쓰이|쓰여|포함|적혀|들어)"
    r"|(?:직접|따로)\s*(?:적어|써|채워|보태)야"
    r"|(?:설명하|작성하|서술하|쓰)려면[^.]{0,40}(?:적어야|써야|채워야)"
    r"|재료에\s*(?:적혀|없|있는 내용)"
    r"|말씀드릴 수|확인되지 않았"
    r"|아직\s*[^.]{0,20}(?:(?:정|정리|구체화|결정|확정)하지(?:는)? (?:못|않)|정해지지|작성되지|담기지|쓰이지|적혀 있지)"
    r"|(?:적어|써|보태|채워)\s*주(?:세요|시기 바랍니다|시면)"
    r"|(?:적|쓰|담|밝히)지\s*(?:못(?:했|하)|않았)"  # "구체적으로 적지 못했지만"·"구체적으로 적지 않았습니다": 글이 자기 부족을 말함
    # 글이 자기 자신을 평가하는 어구(「이 내용만으로 충분히 설명하기는 어렵습니다」). 「적지 않아」는 「적지 않은 경험」(= 많은)과 갈리므로
    # 「구체적으로·자세히·정확히」 뒤에서만 본다(「행사 규모가 적지 않아」처럼 명사 단서는 정상 문장과 갈리지 않음).
    r"|(?:이|위)\s*(?:내용|경험|재료|자료)만으로(?:는)?[^.]{0,40}(?:어렵|부족|충분하지|불충분)"
    # 쓰지 못한 내용을 쓰겠다는 예고. 「구체적으로」가 붙은 것만 본다(말끝 「~하고자 합니다」는 정상 문장과 같음).
    r"|(?:이유|계기|주제|계획|방법|내용)[^.]{0,40}구체적으로\s*(?:적|쓰|세우|정리|밝히|제시|설명)(?:고자|겠습니다)"
    r"|충분히\s*(?:설명|설득|뒷받침|보여)[^.]{0,12}(?:어렵|힘들|수 없|못)"
    # 학생에게 하는 조언(「설명하려면 … 제시할 필요가 있습니다」). 「~하려면」이 앞에 있을 때만 봐서 「살펴볼 필요가 있다고 느꼈습니다」는 남긴다.
    r"|(?:설명하|작성하|서술하|쓰|보여 주|드러내|완성하)려면[^.]{0,60}(?:제시|보태|밝히|채워|언급|덧붙)\S{0,3}\s*(?:필요(?:가|는)|싶)"
    r"|(?:구체적으로|자세히|정확히)[^.]{0,20}?(?:적|쓰|밝히)지\s*않아"
)

# 못 쓴 부분(unfilled)에 올리면 안 되는 항목: 성적·소득·자격증·어학·면접처럼 글이 아니라 증빙 서류나 면접으로 평가되는 것 (프롬프트 규칙 10-2).
# 학생이 쓸 계획·목표를 묻는 항목(「성적 목표」 등)은 글로 채울 수 있으니 남긴다.
_NOT_WRITABLE_TOPIC = re.compile(r"성적|평점|학점|소득|수급|자격증|어학|면접|증빙")
_WRITABLE_TOPIC = re.compile(r"계획|목표|다짐")


def _drop_meta_sentences(text: str) -> tuple[str, int]:
    """문단에서 재료·AI 사정을 말하는 문장을 빼고, (남은 글, 뺀 문장 수)를 돌려준다."""
    sentences = re.split(r"(?<=[.!?])\s+", text)
    kept = [s for s in sentences if not _META_SENTENCE.search(s)]
    return " ".join(kept), len(sentences) - len(kept)


def parse_draft(content: str, sources: dict[str, str], labels: dict[str, str]) -> dict:
    """초안 챗봇 JSON을 검증한다. 읽을 수 없으면 ValueError. blocked면 {"blocked": 이유}만 돌려준다.

    - 근거 quote가 재료에 그대로 없으면 그 근거를 지운다 (공백·줄바꿈 차이는 무시). from의 재료를 먼저 보고,
      거기 없으면 다른 재료에서 찾아 출처를 고친다. 4자 미만 quote는 근거로 치지 않는다.
    - 문단 text의 숫자(통째로 비교)가 남은 근거 어디에도 없으면 status를 check_numbers로, 근거가 하나도 안 남으면 no_source로 둔다.
    - 문단은 6개, 근거는 문단당 4개, 못 쓴 부분(unfilled)은 4개까지.
    - 못 쓴 부분(unfilled)에 성적·소득·자격증·어학·면접처럼 서류나 면접으로 평가되는 항목이 있으면 뺀다(규칙 10-2). 「~ 계획·목표」는 남긴다.
    - 본문에 재료·AI 사정을 말하는 문장(「이 글에 담기지 않았습니다」「직접 적어야 합니다」 등)이 있으면 그 문장을 뺀다.
      문단이 통째로 그런 문장뿐이면 문단을 버린다. 뺀 문장 수는 meta_removed로 돌려준다.
    """
    data = _load_json_object(content)
    if "paragraphs" not in data and "blocked" not in data:
        for value in data.values():  # Studio 스키마 필드로 한 겹 감싸져 온 경우
            inner = value if isinstance(value, dict) else None
            if inner is None and isinstance(value, str) and "paragraphs" in value:
                try:
                    inner = _load_json_object(value)
                except (ValueError, json.JSONDecodeError):
                    continue
            if inner is not None and ("paragraphs" in inner or "blocked" in inner):
                data = inner
                break
    reason = _blocked_reason(data)
    if reason:
        return {"blocked": reason}

    squashed = {key: _squash(text) for key, text in sources.items()}
    paragraphs = []
    meta_removed = 0
    for item in data.get("paragraphs") or []:
        if not isinstance(item, dict):
            continue
        text = " ".join(str(item.get("text") or "").split())
        text, dropped = _drop_meta_sentences(text)
        meta_removed += dropped
        if not text:
            continue
        kept = _keep_quotes(item.get("sources"), squashed, labels, 4)
        evidence = {n for k in kept for n in _numbers(k["quote"])}
        numbers = []
        for shown, value in _numbers(text, with_shown=True):
            if value not in evidence and shown not in numbers:
                numbers.append(shown)
        status = "no_source" if not kept else ("check_numbers" if numbers else "ok")
        paragraphs.append({
            "text": text, "shows": _text(item.get("shows"), 60), "sources": kept,
            "status": status, "unverified_numbers": numbers if kept else [],
        })
    paragraphs = paragraphs[:6]

    unfilled = []
    unfilled_removed = 0
    for item in data.get("unfilled") or []:
        if isinstance(item, dict) and _text(item.get("topic"), 120):
            topic = _text(item.get("topic"), 120)
            if _NOT_WRITABLE_TOPIC.search(topic) and not _WRITABLE_TOPIC.search(topic):
                unfilled_removed += 1
                continue
            unfilled.append({"topic": topic, "ask": _text(item.get("ask"), 120) or ""})
    unfilled = unfilled[:4]
    if not paragraphs and not unfilled and (meta_removed or unfilled_removed):  # 본문이 모두 재료·AI 사정 문장이라 버린 경우: 재료가 모자란다고 알린다
        unfilled = [{"topic": "이 문항에 쓸 재료", "ask": "마스터 자소서나 경험 목록에 이 문항에 맞는 경험을 더 적어 보기"}]
    if not paragraphs and not unfilled:
        raise ValueError("초안도 못 쓴 부분도 없어요")
    return {"paragraphs": paragraphs, "unfilled": unfilled, "meta_removed": meta_removed, "unfilled_removed": unfilled_removed}


def parse_fit(content: str, sources: dict[str, str], labels: dict[str, str], criteria: list[str]) -> dict:
    """적합성 분석 JSON을 검증한다. 읽을 수 없으면 ValueError. blocked면 {"blocked": 이유}만 돌려준다.

    - 결과는 공고의 평가 요소(criteria) 순서·이름대로만 남긴다. 챗봇이 만든 요소는 버리고, 빠진 요소는 unverified로 채운다.
    - 근거(quote)가 재료에 그대로 없으면 지운다. enough·partial인데 남은 근거가 없으면 unverified로 낮춘다.
    - level은 enough·partial·lacking만 인정한다. 근거는 요소당 3개까지.
    """
    data = _load_json_object(content)
    if "criteria" not in data and "blocked" not in data:
        for value in data.values():  # Studio 스키마 필드로 한 겹 감싸져 온 경우
            inner = value if isinstance(value, dict) else None
            if inner is None and isinstance(value, str) and "criteria" in value:
                try:
                    inner = _load_json_object(value)
                except (ValueError, json.JSONDecodeError):
                    continue
            if inner is not None and ("criteria" in inner or "blocked" in inner):
                data = inner
                break
    reason = _blocked_reason(data)
    if reason:
        return {"blocked": reason}
    rows = [row for row in data.get("criteria") or [] if isinstance(row, dict)]
    if not rows:
        raise ValueError("분석한 평가 요소가 없어요")

    squashed = {key: _squash(text) for key, text in sources.items()}
    by_name = {_squash(name): name for name in criteria}
    found: dict[str, dict] = {}
    for row in rows:
        key = _squash(str(row.get("name") or ""))
        name = by_name.get(key) or next((n for k, n in by_name.items() if len(key) >= 2 and (key in k or k in key)), None)
        if name is None or name in found:
            continue
        kept = _keep_quotes(row.get("sources"), squashed, labels, 3)
        level = str(row.get("level") or "").strip().lower()
        if level not in ("enough", "partial", "lacking"):
            level = "unverified"
        if level in ("enough", "partial") and not kept:
            level = "unverified"
        found[name] = {
            "name": name, "level": level, "why": _text(row.get("why"), 160) or "",
            "evidence": kept, "ask": _text(row.get("ask"), 120) or "",
        }
    ordered = [
        found.get(name) or {"name": name, "level": "unverified", "why": "AI가 이 요소를 분석하지 않았어요.", "evidence": [], "ask": ""}
        for name in criteria
    ]
    if all(row["name"] not in found for row in ordered):
        raise ValueError("공고의 평가 요소와 맞는 결과가 없어요")
    return {"criteria": ordered, "overall": _text(data.get("overall"), 240) or ""}


def _limit_phrase(limit: Limit) -> str:
    unit = "CP949 바이트" if limit.unit == "bytes" else ("공백 포함 글자" if limit.count_spaces else "공백 제외 글자")
    word = "바이트" if limit.unit == "bytes" else "자"
    if limit.min_chars is not None and limit.max_chars is not None:
        return f"{unit} {limit.min_chars:,}~{limit.max_chars:,}{word}"
    if limit.max_chars is not None:
        return f"{unit} {limit.max_chars:,}{word} 이내"
    return f"{unit} {limit.min_chars:,}{word} 이상"


def _off_by(status: str | None, current: int, limit: Limit | None) -> int:
    """분량을 얼마나 벗어났는지 (맞으면 0)."""
    if limit is None or status not in ("over", "under"):
        return 0
    return current - limit.max_chars if status == "over" else limit.min_chars - current


DEFAULT_DRAFT_TARGET = "공백 포함 700~1,000자"  # 공고에 분량이 없을 때 초안이 겨냥하는 기본 목표 (공고가 정한 값이 아님)
_DOC_WORDS = ("자기소개서", "학업계획서", "지원서")


def _split_total_limit(rules: list[str], essays: list, essay_index: int) -> tuple[str, Limit] | None:
    """「자기소개서 총 1,500자 이상」처럼 문서 전체 분량만 있으면 같은 문서의 문항 수로 나눈 문항별 분량을 돌려준다."""
    title = (essays[essay_index].title or "").replace(" ", "")
    for rule in rules:
        flat = rule.replace(" ", "")
        word = next((w for w in _DOC_WORDS if w in flat), None)
        if word is None or word not in title:
            continue
        m = re.search(r"(\d[\d,]*)\s*(자(?!기)|바이트|bytes?)\s*(이내|이하|이상|내외|미만)?", rule, re.IGNORECASE)
        total = parse_limit(m.group(0)) if m else None
        if total is None:
            continue
        count = sum(1 for e in essays if word in (e.title or "").replace(" ", "")) or 1
        part = Limit(
            min_chars=total.min_chars // count if total.min_chars is not None else None,
            max_chars=total.max_chars // count if total.max_chars is not None else None,
            unit=total.unit, count_spaces=total.count_spaces,
        )
        return f"{m.group(0).strip()} ÷ {count}문항", part
    return None


def _plan_quotes(plan: str | None) -> str:
    """소재 찾기 정리에서 학생이 한 말을 근거 확인용으로 모은다. 문항 원문 줄은 학생의 말이 아니라 뺀다.

    - 소재 메모·글의 구성: 큰따옴표 인용
    - 소재 배분(「- 문항 N (제목): 소재 요약 → 이유」): 따옴표가 없으면 요약 부분(콜론 뒤 ~ 화살표 앞).
      코치가 학생이 대화에서 한 말을 정리한 것이라, 이 요약의 사실은 학생 재료로 쓸 수 있다. 「→ 이유」는 코치의 말이라 뺀다.
    """
    quotes: list[str] = []
    for line in (plan or "").splitlines():
        if line.lstrip("-• ").startswith("문항:"):
            continue
        found = [q.strip() for q in re.findall(r'["“]([^"”]{4,})["”]', line)]
        if not found:
            m = re.match(r"^\s*[-•]?\s*문항\s*\d+\s*(?:\([^)]*\))?\s*[:：]\s*(.+?)\s*(?:→.*)?$", line)
            if m and len(m.group(1)) >= 4 and "아직 소재 없음" not in m.group(1):
                found = [m.group(1).strip()]
        quotes += found
    return chr(10).join(dict.fromkeys(quotes))


def _spread_note(essays: list, essay_index: int, others: list[str]) -> str | None:
    """같은 지원서의 다른 문항 제목과 이미 쓴 글을 알려 문항마다 다른 경험·이력을 고르게 한다."""
    titles = [(e.title or f"문항 {i + 1}") for i, e in enumerate(essays) if i != essay_index]
    written = [t.strip()[:500] for t in others if t and t.strip()]
    if not titles and not written:
        return None
    head = ("같은 지원서에는 다른 문항도 있어요: " + ", ".join(titles) + ". ") if titles else ""
    head += "문항마다 서로 다른 경험과 이력을 골라 쓰고, 같은 활동·사실·숫자를 이 글에서 되풀이하지 마세요."
    if not written:
        return head
    lines = [head, "다른 문항에 이미 쓴 글(여기에 나온 경험은 이 문항에서 빼고, 재료에서 아직 쓰지 않은 경험을 쓰세요):"]
    return "\n".join(lines + [f"- {t}" for t in written])


def _writing_target(limit: Limit) -> Limit:
    """초안이 겨냥할 범위. 최대만 있으면 최대의 80% 이상, 최소만 있으면 최소의 1.4배 이내로 잡는다. 둘 다 있으면 그대로."""
    if limit.min_chars is None and limit.max_chars is not None:
        return replace(limit, min_chars=int(limit.max_chars * 0.8))
    if limit.max_chars is None and limit.min_chars is not None:
        return replace(limit, max_chars=int(limit.min_chars * 1.4))
    return limit


# ---------- 엔드포인트 ----------

@router.post("/review", response_model=ReviewResponse, dependencies=[Depends(ai_guard)])
def review(body: ReviewRequest, client: SnowchatClient = Depends(get_snowchat_client)) -> ReviewResponse:
    """초안을 공고 평가 요소별로 점검한다. 고쳐 쓴 문장은 돌려주지 않는다.

    v2: 막연한 문장 구체화 질문, 분량 맞추기(줄일 후보 문장·더 보여 줄 곳), 글의 구성대로 썼는지, 여러 문항 사이 중복·불일치.
    """
    draft = normalize(body.draft)
    if len(draft) < 30:
        raise HTTPException(status_code=422, detail="초안을 30자 이상 붙여 넣어 주세요.")
    scholarship, essays, essay_index = _load(body.scholarship_id, body.essay_index)
    essay = essays[essay_index] if essay_index is not None else None

    # 분량: 공고 데이터가 먼저, 없으면 학생이 양식에서 보고 넣은 값
    limit_text, limit_source = (essay.limit, "공고") if essay and essay.limit else (None, None)
    if not limit_text and body.limit_override and body.limit_override.strip():
        limit_text, limit_source = body.limit_override.strip(), "직접 입력"
    limit: Limit | None = parse_limit(limit_text)
    count = count_text(draft)
    status = limit_status(count, limit)
    sentences = split_sentences(draft)

    count_line = f"공백 포함 {count.chars_with_spaces}자 · 공백 제외 {count.chars_without_spaces}자 · {count.bytes_cp949}바이트"
    if limit is not None:
        unit_word = "바이트" if limit.unit == "bytes" else "자"
        current = measure(count, limit)
        if status == "over":
            count_line += f" · 분량 {limit_text}: {current - limit.max_chars}{unit_word} 넘침"
        elif status == "under":
            count_line += f" · 분량 {limit_text}: {limit.min_chars - current}{unit_word} 모자람"
        else:
            count_line += f" · 분량 {limit_text}: 맞음"

    # 여러 문항 함께 점검 (F): 지금 문항이 아닌, 이 공고에 있는 문항만
    others = []
    for other in body.other_answers:
        text = normalize(other.draft)
        if other.essay_index != essay_index and other.essay_index < len(essays) and text and all(o[0] != other.essay_index for o in others):
            others.append((other.essay_index, essays[other.essay_index], text))

    dday = read_dday(scholarship.id)
    context = with_extra_notes(build_application_context(scholarship, essay_index, dday.school, dday.foundation), scholarship)
    messages = build_review_messages(
        context, draft, count_line,
        sentences=sentences,
        plan=normalize(body.plan) if body.plan and body.plan.strip() else None,
        essay_index=essay_index,
        others=others,
    )
    request_id, result = _call(client, get_settings().snowchat_feedback_chatbot_id, "feedback_review", scholarship.id, messages)

    essay_indexes = ({essay_index} | {o[0] for o in others}) if essay_index is not None else set()
    try:
        parsed = parse_review(
            result.content, evaluation_criteria(scholarship), draft, essay is not None,
            sentences=sentences, length_state=status, has_plan=bool(body.plan and body.plan.strip()),
            essay_indexes=essay_indexes,
        )
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail="AI 점검 결과를 읽지 못했어요. 잠시 후 다시 시도해 주세요.") from exc

    def sentence_len(no: int) -> int:
        return measure(count_text(sentences[no - 1]), limit) if limit else count_text(sentences[no - 1]).chars_with_spaces

    vague = [{"sentence": sentences[v["no"] - 1], "chars": sentence_len(v["no"]), "question": v["question"]} for v in parsed.pop("vague")]
    trim_rows, expand = parsed.pop("trim"), parsed.pop("expand")
    length_fix = None
    if limit is not None and status in ("over", "under"):
        after = None
        if trim_rows:
            after = length_after_removing(draft, sentences, {t["no"] for t in trim_rows}, limit)
        after_status = None
        if after is not None:
            after_status = "over" if limit.max_chars is not None and after > limit.max_chars else (
                "under" if limit.min_chars is not None and after < limit.min_chars else "ok")
        length_fix = LengthFix(
            status=status,
            current=measure(count, limit),
            target=limit.max_chars if status == "over" else limit.min_chars,
            unit=limit.unit,
            trim=[TrimCandidate(sentence=sentences[t["no"] - 1], chars=sentence_len(t["no"]), reason=t["reason"]) for t in trim_rows],
            after_trim=after,
            after_trim_status=after_status,
            expand=[ExpandHint(**e) for e in expand],
        )

    return ReviewResponse(
        request_id=request_id,
        scholarship_id=scholarship.id,
        essay_index=essay_index,
        count=TextCountInfo(
            chars_with_spaces=count.chars_with_spaces,
            chars_without_spaces=count.chars_without_spaces,
            bytes_cp949=count.bytes_cp949,
            limit=limit_text,
            limit_source=limit_source if limit is not None else None,
            limit_unit=limit.unit if limit is not None else None,
            limit_status=status,
        ),
        vague=vague,
        length_fix=length_fix,
        credits=result.credits,
        elapsed_ms=result.elapsed_ms,
        **parsed,
    )


def _run_coach(body: CoachRequest, client: SnowchatClient):
    """소재 찾기 한 턴: 요청 검사 → 메시지 조립 → 챗봇 호출. (요청 id, 챗봇 응답, 공고, 문항 번호)를 돌려준다."""
    message = body.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="메시지를 입력해 주세요.")
    whole = body.scope == "all"
    scholarship, essays, essay_index = _load(body.scholarship_id, None if whole else body.essay_index, default_first=not whole)
    dday = read_dday(scholarship.id)
    context = with_extra_notes(build_application_context(scholarship, essay_index, dday.school, dday.foundation), scholarship)
    workspace = coach_uses_workspace()
    review_mode = body.weak_criteria is not None
    if review_mode and whole:
        raise HTTPException(status_code=422, detail="보완 질문은 문항 하나씩 해요. 문항을 골라 주세요.")
    if review_mode and not workspace:
        raise HTTPException(status_code=503, detail="보완 질문은 지금 쓸 수 없어요. 잠시 뒤 다시 시도해 주세요.")
    weak = format_weak_criteria(
        (w.criterion, w.status, w.advice) for w in (body.weak_criteria or []) if w.status in WEAK_STATUSES
    )
    messages = build_coach_messages(
        context, message, body.history, body.experiences,
        scope=body.scope, essay_count=len(essays),
        carry_over=None if whole else body.carry_over,
        other_materials=body.other_materials,
        review_mode=review_mode, weak_criteria=weak, current_draft=body.current_draft,
        workspace=workspace,
    )
    request_id, result = _call(client, get_settings().snowchat_coach_chatbot_id, "feedback_coach", scholarship.id, messages)
    return request_id, result, scholarship, essay_index


# 코치가 답에 쓰는 신호 (studio/workspace/coach_agent.md 「초안 반영과 수정 요청」). 학생에게는 보이지 않고 서버가 읽어 초안 챗봇을 이어 부른다.
# - 주 방식: 초안이 있을 때 매 답의 첫 줄 「[판단] 질문|반영|수정」.
# - 옛 방식(받아 준다): 답 맨 끝의 「[초안 반영]」·「[초안 수정]」 블록.
_JUDGE_LINE = re.compile(r"^\[판단\][ \t]*(질문|반영|수정)[ \t]*$")
_PAYLOAD_LINE = re.compile(r"^-\s*문항\s*\d+\s*(\(.*\))?\s*:.*→")
_ACTION_LINE = re.compile(r"^\[(초안 반영|초안 수정)\][ \t]*$", re.M)


def _action_payload(kind: str, lines: list[str]) -> tuple[str, list[str]]:
    """신호 아래 줄에서 (본문, 나머지 줄)을 나눈다. 반영은 「- 」로 시작하는 연속 줄 3개·1,500자, 수정은 첫 줄·500자."""
    while lines and not lines[0].strip():
        lines = lines[1:]
    if kind == "reflect":
        n = 0
        while n < len(lines) and lines[n].strip().startswith("-"):
            n += 1
        return "\n".join(ln.strip() for ln in lines[:n][:3])[:1500], lines[n:]
    return (lines[0].strip()[:500], lines[1:]) if lines else ("", [])


def split_chat_action(answer: str) -> tuple[str, str | None, str]:
    """코치 답에서 신호를 떼어 (학생에게 보일 글, 종류, 본문)을 돌려준다.

    - 종류는 "reflect"(학생이 대화에서 말한 소재를 초안에 반영) / "revise"(초안 문장 수정 요청) / None.
    - 첫 줄이 「[판단] …」이면 그 줄과 본문 줄을 떼고 나머지가 학생에게 보일 글이다. 「질문」이면 종류 없이 나머지를 그대로 돌려준다.
    - 첫 줄이 판단 줄이 아니면 옛 방식(맨 끝 블록)으로 읽는다: 마지막 블록만 신호로 본다.
    - 신호 줄은 쓰든 못 쓰든 학생에게 보일 글에서는 항상 뺀다.
    """
    text = answer.strip()
    lines = text.split("\n")
    judge = _JUDGE_LINE.match(lines[0].strip()) if lines else None
    if judge:
        kind = {"질문": None, "반영": "reflect", "수정": "revise"}[judge.group(1)]
        if kind is None:
            return "\n".join(lines[1:]).strip(), None, ""
        payload, rest = _action_payload(kind, lines[1:])
        return "\n".join(rest).strip(), kind, payload
    if lines and _PAYLOAD_LINE.match(lines[0].strip()):  # 판단 줄을 빠뜨리고 반영 본문 줄(「- 문항 N (제목): … → …」)로 시작한 답: 반영으로 읽고 줄은 뺀다
        payload, rest = _action_payload("reflect", lines)
        return "\n".join(rest).strip(), "reflect", payload
    matches = list(_ACTION_LINE.finditer(text))
    if not matches:
        return text, None, ""
    last = matches[-1]
    kind = "reflect" if last.group(1) == "초안 반영" else "revise"
    payload, _ = _action_payload(kind, text[last.end():].split("\n"))
    return text[: last.start()].strip(), kind, payload


MISROUTE_NOTICE = "요청을 잘 이해하지 못했어요. 더 이야기하고 싶은 경험이나, 초안에서 고치고 싶은 부분을 한 번 더 말해 주세요."


def is_draft_agent_reply(text: str) -> bool:
    """분류가 학생 말을 초안 Agent로 보냈을 때 나오는 JSON 답(초안·막힘 안내)인지.

    API 응답에는 어느 분기가 답했는지 표시가 없어서, 코치 답이 이 JSON 모양이면 초안 Agent가 답한 것으로 본다.
    이 답은 학생에게 그대로 보이면 안 되고, 서버가 초안 요청으로 다시 처리하거나 안내문으로 바꾼다.
    """
    t = text.strip()
    if not t.startswith("{"):
        return False
    try:
        data = json.loads(t)
    except ValueError:
        return False
    return isinstance(data, dict) and ("paragraphs" in data or "blocked" in data)


@router.post("/coach", response_model=CoachResponse, dependencies=[Depends(ai_guard)])
def coach(body: CoachRequest, client: SnowchatClient = Depends(get_coach_client)) -> CoachResponse:
    """깔때기 질문으로 학생의 소재를 끌어내고, 끝에 학생 답을 인용한 소재 메모와 글의 구성을 제안한다.

    경험 목록을 붙여 넣으면 그 안에서 문항·평가 요소에 맞는 경험을 먼저 추천한다.
    """
    request_id, result, _, _ = _run_coach(body, client)
    if coach_uses_workspace():
        answer = MISROUTE_NOTICE if is_draft_agent_reply(result.content) else split_chat_action(result.content)[0]
    else:
        answer = result.content
    return CoachResponse(request_id=request_id, answer=answer, credits=result.credits, elapsed_ms=result.elapsed_ms)


def _collect_materials(student_id: str | None, exclude_items: list[str], experiences_text: str | None, action: str):
    """재료: 프로필의 마스터 자소서(뺀 항목 제외, 쓴 항목만 틀 순서대로) + 화면이 합친 경험 목록.

    돌려주는 값: (마스터 [(id, 제목, 글)], 정리한 경험 목록, 근거 확인용 {id: 글}, {id: 제목}). 재료가 없으면 422.
    """
    masters: list[tuple[str, str, str]] = []
    if student_id:
        _require_student(student_id)
        try:
            saved = materials.read_master(student_id)
        except materials.MaterialsUnavailable:
            saved = {}  # DB가 꺼진 환경에서는 경험 목록만으로 진행한다
        skip = set(exclude_items)
        for item in materials.load_template()["items"]:
            text = (saved.get(item["id"]) or ("", ""))[0].strip()
            if text and item["id"] not in skip:
                masters.append((item["id"], item["title"], text))
    experiences = format_experiences(experiences_text)
    if not masters and not experiences:
        raise HTTPException(status_code=422, detail=f"마스터 자소서나 경험 목록을 먼저 채워 주세요. 학생이 쓴 내용만 재료로 쓰기 때문에 재료가 없으면 {action} 않아요.")
    sources = {item_id: text for item_id, _, text in masters}
    labels = {item_id: title for item_id, title, _ in masters}
    if experiences:
        sources["list"], labels["list"] = experiences, "경험 목록"
    return masters, experiences, sources, labels


@router.post("/draft", response_model=EssayDraftResponse, dependencies=[Depends(ai_guard)])
def draft(body: EssayDraftRequest, client: SnowchatClient = Depends(get_draft_client)) -> EssayDraftResponse:
    """마스터 자소서와 경험 목록을 재료로 문항 하나의 초안을 쓴다. 학생이 읽고 고쳐 쓰는 글이다.

    - AI 활용 규정이 있는 공고는 챗봇을 부르지 않고 blocked로 돌려준다.
    - 문단마다 근거(quote)가 재료에 실제로 있는지, 글 속 숫자가 근거에 있는지 서버가 다시 확인한다.
    - 글자 수는 코드가 센다. 분량을 벗어나면 한 번만 다시 쓰게 하고, 그래도 안 맞으면 숫자와 함께 알린다.
    - 초안·재료는 저장하지 않고, 로그에는 글자 수와 크레딧만 남긴다.
    """
    scholarship, essays, essay_index = _load(body.scholarship_id, body.essay_index)
    if essay_index is None:
        raise HTTPException(status_code=422, detail="이 공고는 문항을 찾지 못해서 초안을 쓸 수 없어요. 공고 원문의 양식을 보며 직접 써 주세요.")
    extra = (body.extra_materials or "").strip() or None
    revision = body.revision
    if extra and (body.current_draft or "").strip() and not (revision or "").strip():
        revision = EXTRA_REVISION  # 편집기에 글이 있으면 보완 소재를 그 글에 반영한다
    if (revision or "").strip() and not (body.current_draft or "").strip():
        raise HTTPException(status_code=422, detail="고칠 글이 없어요. 초안을 먼저 받거나 써 주세요.")
    essay = essays[essay_index]
    app_info = scholarship.application
    base = dict(scholarship_id=scholarship.id, essay_index=essay_index)

    if app_info is not None and (app_info.ai_policy or "").strip():
        return EssayDraftResponse(blocked=True, reason=AI_POLICY_BLOCK, **base)

    masters, experiences, sources, labels = _collect_materials(body.student_id, body.exclude_items, body.experiences, "초안을 쓰지")

    limit_text = essay.limit or (body.limit_override or "").strip() or None
    limit: Limit | None = parse_limit(limit_text)
    limit_source = ("공고" if essay.limit else "직접 입력") if limit is not None else None
    if limit is None:
        split = _split_total_limit(app_info.writing_rules, essays, essay_index) if app_info is not None else None
        if split is not None:
            (limit_text, limit), limit_source = split, "합계 배분"
        else:
            limit_text, limit, limit_source = DEFAULT_DRAFT_TARGET, parse_limit(DEFAULT_DRAFT_TARGET), "기본 목표"
    limit = _writing_target(limit)
    dday = read_dday(scholarship.id)
    context = build_application_context(scholarship, essay_index, dday.school, dday.foundation)
    bot_id = get_settings().snowchat_draft_chatbot_id

    spread = _spread_note(essays, essay_index, body.other_drafts)
    plan = (body.plan or "").strip() or None
    current_text = (body.current_draft or "").strip() if revision else ""
    if current_text:  # 고치는 글은 학생이 쓴 글이다. 그 문장과 숫자는 근거로 인정해 지우지 않게 한다
        sources["draft"], labels["draft"] = current_text, "내가 쓴 글"
    plan_quotes = "\n".join(dict.fromkeys(filter(None, (_plan_quotes(plan) + "\n" + _plan_quotes(extra)).split("\n"))))
    if plan_quotes:  # 소재 찾기에서 학생이 말한 소재(보완 질문 포함)도 근거로 쓸 수 있다
        sources["plan"], labels["plan"] = plan_quotes, "소재 찾기 대화"

    def write(adjust: str | None):
        messages = build_draft_messages(
            context, masters, experiences, body.memo, _limit_phrase(limit) if limit else None, adjust,
            notes=extra_notes_block(scholarship), others=spread, plan=plan,
            current=body.current_draft if revision else None, revision=revision, extra=extra,
        )
        request_id, result = _call(client, bot_id, "feedback_draft", scholarship.id, messages)
        try:
            parsed = parse_draft(result.content, sources, labels)
        except (ValueError, json.JSONDecodeError) as exc:
            raise HTTPException(
                status_code=502,
                detail="AI 초안을 읽지 못했어요. 재료에 이름·연락처가 들어 있다면 빼고 다시 시도해 주세요.",
            ) from exc
        return request_id, result, parsed

    request_id, result, parsed = write(None)
    credits, elapsed = result.credits, result.elapsed_ms
    if "blocked" in parsed:
        return EssayDraftResponse(request_id=request_id, blocked=True, reason=parsed["blocked"], credits=credits, elapsed_ms=elapsed, **base)

    def measured(paragraphs: list[dict]):
        joined = "\n\n".join(p["text"] for p in paragraphs)
        count = count_text(joined)
        return joined, count, limit_status(count, limit)

    text, count, status = measured(parsed["paragraphs"])
    retried = False
    if limit is not None and parsed["paragraphs"] and status in ("over", "under"):
        # 분량이 안 맞으면 코드가 센 글자 수를 알려 주고 한 번만 다시 쓰게 한다. 못 쓰거나 더 나빠지면 처음 초안을 쓴다.
        word = "바이트" if limit.unit == "bytes" else "자"
        diff = _off_by(status, measure(count, limit), limit)
        adjust = f"지난 초안 {measure(count, limit):,}{word}: {abs(diff):,}{word} {'넘침' if status == 'over' else '모자람'}"
        try:
            _, again, parsed_again = write(adjust)
        except HTTPException:
            again = parsed_again = None
        if again is not None:
            credits = (credits or 0) + (again.credits or 0) if (credits is not None or again.credits is not None) else None
            elapsed += again.elapsed_ms
            retried = True
            if "blocked" not in parsed_again and parsed_again["paragraphs"]:
                text2, count2, status2 = measured(parsed_again["paragraphs"])
                if abs(_off_by(status2, measure(count2, limit), limit)) <= abs(diff):
                    parsed, text, count, status = parsed_again, text2, count2, status2

    length_note = None
    shrunk = len(current_text) >= 80 and parsed["paragraphs"] and count_text(text).chars_with_spaces < len(current_text) * SHRINK_RATIO
    if shrunk:
        length_note = (f"고친 글이 이전 글({len(current_text):,}자)보다 많이 줄었어요. 줄이려던 게 아니라면 「되돌리기」로 이전 글을 되살려 주세요.")
    elif limit is not None and parsed["paragraphs"] and status in ("over", "under"):
        word = "바이트" if limit.unit == "bytes" else "자"
        diff = abs(_off_by(status, measure(count, limit), limit))
        length_note = f"분량({limit_text or _limit_phrase(limit)})을 {diff:,}{word} {'넘었어요. 덜 중요한 문장을 줄여 주세요.' if status == 'over' else '못 채웠어요. 경험을 더 구체적으로 보태 주세요.'}"

    return EssayDraftResponse(
        request_id=request_id,
        text=text,
        paragraphs=[EssayDraftParagraph(**{**p, "sources": [EssayDraftSource(**s) for s in p["sources"]]}) for p in parsed["paragraphs"]],
        unfilled=[EssayDraftUnfilled(**u) for u in parsed["unfilled"]],
        count=TextCountInfo(
            chars_with_spaces=count.chars_with_spaces,
            chars_without_spaces=count.chars_without_spaces,
            bytes_cp949=count.bytes_cp949,
            limit=limit_text,
            limit_source=limit_source,
            limit_unit=limit.unit if limit is not None else None,
            limit_status=status,
        ),
        length_note=length_note,
        retried=retried,
        credits=credits,
        elapsed_ms=elapsed,
        **base,
    )


class ChatRequest(CoachRequest):
    """한 창 대화(소재 찾기 + 초안 반영). 코치 요청에 초안 요청에 필요한 재료를 더한다. 문항 하나에서만 쓴다."""

    student_id: str | None = Field(default=None, description="주면 프로필의 마스터 자소서를 초안 재료로 쓴다 (`/feedback/draft`와 같음)")
    exclude_items: list[str] = Field(default_factory=list, max_length=5, description="이 공고에서 뺄 마스터 자소서 항목 id")
    limit_override: str | None = Field(default=None, max_length=40, description="공고에 분량이 없을 때 학생이 입력한 분량")
    other_drafts: list[str] = Field(default_factory=list, max_length=8, description="같은 지원서의 다른 문항 글(되풀이 방지)")


class ChatResponse(BaseModel):
    request_id: str
    answer: str = Field(description="학생에게 보일 코치의 답. 반영·수정 신호 블록은 뺀 글")
    action: Literal["reflect", "revise"] | None = Field(
        default=None, description="코치가 초안 반영(reflect)·수정(revise)을 요청해 서버가 초안 챗봇을 이어 불렀으면 그 종류",
    )
    draft: EssayDraftResponse | None = Field(default=None, description="action이 있을 때 반영·수정된 초안(`/feedback/draft` 응답과 같은 모양). 화면은 편집기 글을 이것으로 바꾼다")
    draft_error: str | None = Field(default=None, description="초안 반영·수정이 실패했을 때 학생에게 보일 이유. answer는 그대로 쓸 수 있다")
    credits: float | None = None
    elapsed_ms: int


@router.post("/chat", response_model=ChatResponse, dependencies=[Depends(ai_guard)])
def chat(
    body: ChatRequest,
    coach_client: SnowchatClient = Depends(get_coach_client),
    draft_client: SnowchatClient = Depends(get_draft_client),
) -> ChatResponse:
    """소재 찾기 대화 한 턴. 코치가 학생 말을 읽고 답하고, 학생이 반영에 동의하거나 요청하면(자연어) 서버가 초안에 이어 반영한다.

    - 의도는 코치(LLM)가 정하고 서버는 코치가 매 답 첫 줄에 쓰는 판단 줄([판단] 질문|반영|수정)만 읽는다. 키워드로 맞히지 않는다.
    - 반영은 코치가 정리한 「학생이 대화에서 한 말」을 `extra_materials`로, 수정은 학생 요청을 `revision`으로 `/feedback/draft`에 넘긴다.
    - 편집기에 글이 없으면(current_draft 없음) 신호는 무시한다. 작성 도우미 챗봇이 연결되지 않았으면 503.
    - 초안 호출이 실패해도 코치의 답은 그대로 돌려주고 draft_error에 이유를 담는다.
    """
    if not coach_uses_workspace():
        raise HTTPException(status_code=503, detail="한 창 대화는 지금 쓸 수 없어요. 잠시 뒤 다시 시도해 주세요.")
    if body.scope != "essay":
        raise HTTPException(status_code=422, detail="한 창 대화는 문항 하나씩 해요. 문항을 골라 주세요.")
    request_id, result, _, essay_index = _run_coach(body, coach_client)
    answer, kind, payload = split_chat_action(result.content)
    if is_draft_agent_reply(result.content):
        # 분류가 학생 말을 초안 Agent로 보낸 경우(예: 문장 고쳐 달라는 말). 그 답에는 쓸 수 있는 글이 없으니 버리고,
        # 학생 말을 수정 요청으로 초안 요청에 이어서 처리한다. 고칠 초안이 없으면 안내문만 돌려준다.
        has_draft = bool((body.current_draft or "").strip())
        answer, kind, payload = ("초안을 고칠게요.", "revise", body.message.strip()[:500]) if has_draft else (MISROUTE_NOTICE, None, "")
    credits, elapsed = result.credits, result.elapsed_ms
    action, draft_resp, draft_error = None, None, None
    if kind and payload and (body.current_draft or "").strip():
        action = kind
        try:
            draft_resp = draft(
                EssayDraftRequest(
                    scholarship_id=body.scholarship_id, essay_index=essay_index, student_id=body.student_id,
                    exclude_items=body.exclude_items, experiences=body.experiences, limit_override=body.limit_override,
                    plan=body.carry_over, other_drafts=body.other_drafts, current_draft=body.current_draft,
                    revision=payload if kind == "revise" else None,
                    extra_materials=payload if kind == "reflect" else None,
                ),
                client=draft_client,
            )
            if draft_resp.credits is not None:
                credits = (credits or 0.0) + draft_resp.credits
            elapsed += draft_resp.elapsed_ms or 0
        except HTTPException as exc:
            draft_error = str(exc.detail)
    return ChatResponse(request_id=request_id, answer=answer, action=action, draft=draft_resp, draft_error=draft_error, credits=credits, elapsed_ms=elapsed)


@router.post("/fit", response_model=FitResponse, dependencies=[Depends(ai_guard)])
def fit(body: FitRequest, client: SnowchatClient = Depends(get_draft_client)) -> FitResponse:
    """내 자료가 공고의 평가 요소에 얼마나 맞는지 요소별로 본다. 글을 쓰지 않고, 학생을 평가·점수화하지도 않는다.

    - 초안 챗봇의 분석 모드를 쓴다. AI 활용 규정이 있는 공고는 초안과 같이 챗봇을 부르지 않는다.
    - 평가 요소 이름·순서는 공고 데이터가 정한다. 근거 문장은 재료에 실제로 있는지 서버가 다시 확인한다.
    - 재료는 저장하지 않고, 로그에는 글자 수와 크레딧만 남긴다.
    """
    scholarship = get_scholarship(body.scholarship_id)
    if scholarship is None:
        raise HTTPException(status_code=404, detail="장학금을 찾을 수 없습니다.")
    app_info = scholarship.application
    if app_info is not None and (app_info.ai_policy or "").strip():
        return FitResponse(scholarship_id=scholarship.id, blocked=True, reason=AI_POLICY_BLOCK)
    criteria = list(evaluation_criteria(scholarship))
    if not criteria:
        raise HTTPException(status_code=422, detail="이 공고는 평가 요소를 찾지 못해서 적합성을 볼 수 없어요. 공고 원문의 심사 기준을 직접 확인해 주세요.")

    masters, experiences, sources, labels = _collect_materials(body.student_id, body.exclude_items, body.experiences, "적합성을 보지")
    dday = read_dday(scholarship.id)
    context = build_application_context(scholarship, None, dday.school, dday.foundation)
    messages = build_fit_messages(context, masters, experiences, notes=extra_notes_block(scholarship))
    request_id, result = _call(client, get_settings().snowchat_draft_chatbot_id, "feedback_fit", scholarship.id, messages)
    try:
        parsed = parse_fit(result.content, sources, labels, criteria)
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail="AI 분석 결과를 읽지 못했어요. 잠시 후 다시 시도해 주세요.") from exc
    if "blocked" in parsed:
        return FitResponse(request_id=request_id, scholarship_id=scholarship.id, blocked=True, reason=parsed["blocked"], credits=result.credits, elapsed_ms=result.elapsed_ms)
    return FitResponse(
        request_id=request_id, scholarship_id=scholarship.id, overall=parsed["overall"],
        criteria=[FitCriterion(**{**row, "evidence": [FitEvidence(**e) for e in row["evidence"]]}) for row in parsed["criteria"]],
        credits=result.credits, elapsed_ms=result.elapsed_ms,
    )


@router.post("/experiences/convert", response_model=ExperienceFileResponse)
def convert_experiences(file: UploadFile = File(...)) -> ExperienceFileResponse:
    """경험 목록 파일을 텍스트로 바꾼다. AI를 부르지 않고, 파일은 저장하지 않는다.

    결과는 화면의 경험 목록 입력칸에 채워지고, 학생이 확인한 뒤 /feedback/coach의 experiences로 보낸다.
    """
    # def(동기)로 둬서 FastAPI가 스레드풀에서 실행한다: 파일 변환(PDF·문서 해석)이 오래 걸려도 다른 요청이 멈추지 않는다.
    data = file.file.read(MAX_FILE_BYTES + 1)
    try:
        result = convert_experience_file(file.filename or "", data, MAX_EXPERIENCES_CHARS)
    except ExperienceFileError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return ExperienceFileResponse(text=result.text, truncated=result.truncated, kind=result.kind)
