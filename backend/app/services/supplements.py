"""보충값: 학생이 상담 중에 알려 준 값으로 다시 판정 (AI 호출 없음, 서버에 저장하지 않음)

- 지금 받는 값은 전체 평점 하나예요. 척도(4.5 만점·4.3 만점)마다 칸이 따로 있어요 (models.VirtualStudent).
- 숫자는 코드가 꺼내요(parse_gpa). 척도를 알 수 없으면 계산에 넣지 않고 다시 물어요. 척도를 바꿔 계산하지 않아요.
- 포털 값이 있으면 덮어쓰지 않아요. 보충값은 포털에 없는 칸만 채워요 (공식 판정을 뒤집지 못하게).
- 프런트가 응답으로 받은 supplements를 들고 있다가 다음 요청에 그대로 보내요. 서버는 저장하지 않아요.

담당: ③ SNOWCHAT
"""
import re
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

GpaField = Literal["gpa_total", "gpa_total_43"]
SCALES: dict[str, float] = {"gpa_total": 4.5, "gpa_total_43": 4.3}
LABELS: dict[str, str] = {"gpa_total": "전체 평점", "gpa_total_43": "전체 평점"}


class Supplements(BaseModel):
    """학생이 알려 준 값. 허용하지 않은 칸이 오면 422."""

    model_config = ConfigDict(extra="forbid")

    gpa_total: float | None = Field(default=None, ge=0, le=4.5, description="전체 평점, 4.5 만점")
    gpa_total_43: float | None = Field(default=None, ge=0, le=4.3, description="전체 평점, 4.3 만점")

    def filled(self) -> dict[str, float]:
        return {k: v for k, v in self.model_dump().items() if v is not None}


@dataclass(frozen=True)
class ParsedGpa:
    """질문에서 꺼낸 평점. field가 None이면 다시 물어야 하는 값 (reason에 이유)."""

    value: float
    field: GpaField | None
    reason: str | None = None


_NUMBER = re.compile(r"(?<![\d.])(\d\.\d{1,2})(?![\d.])")
# "3.8/4.3", "4.3 만점", "4.3만점 기준", "4.3 기준"
_SCALE = re.compile(r"(?:/\s*(4\.[35])(?![\d.]))|(?:(4\.[35])\s*(?:점\s*)?(?:만점|기준|스케일))")
_GPA_WORDS = ("평점", "학점", "성적", "gpa", "평균")
_SEMESTER_WORDS = ("직전", "지난 학기", "지난학기", "이번 학기", "이번학기", "학기 평점")


def parse_gpa(question: str, *, asked: bool = False) -> ParsedGpa | None:
    """질문에서 전체 평점을 꺼낸다. 평점 이야기가 아니면 None.

    asked: 바로 앞 챗봇 답이 평점을 물었는가 ("3.8이에요"처럼 숫자만 답해도 평점으로 본다)
    """
    text = question.casefold()
    if not asked and not any(w in text for w in _GPA_WORDS):
        return None
    scales = {m.group(1) or m.group(2) for m in _SCALE.finditer(text)}
    body = _SCALE.sub(" ", text)
    numbers = [float(n) for n in _NUMBER.findall(body)]
    if not numbers:
        return None
    if len(numbers) > 1 or len(scales) > 1:
        return ParsedGpa(numbers[0], None, "숫자가 여러 개예요")
    value = numbers[0]
    if any(w in text for w in _SEMESTER_WORDS):
        return ParsedGpa(value, None, "학기 평점인지 전체 평점인지 확인 필요")
    if scales:
        field: GpaField = "gpa_total_43" if scales == {"4.3"} else "gpa_total"
    elif 4.3 < value <= 4.5:
        field = "gpa_total"  # 4.3 만점으로는 나올 수 없는 값
    else:
        return ParsedGpa(value, None, "4.3 만점인지 4.5 만점인지 확인 필요")
    if value > SCALES[field]:
        return ParsedGpa(value, None, f"{SCALES[field]:g} 만점보다 커요")
    return ParsedGpa(value, field)


def merge(previous: Supplements | None, parsed: ParsedGpa | None) -> Supplements:
    """이전 보충값에 이번 질문에서 꺼낸 값을 더한다 (같은 칸이면 새 값)."""
    data = previous.filled() if previous else {}
    if parsed and parsed.field:
        data[parsed.field] = parsed.value
    return Supplements(**data)


def apply_supplements(student: Any, supplements: Supplements | None) -> tuple[Any, dict[str, float]]:
    """포털 값이 비어 있는 칸만 채운 학생과, 실제로 반영한 값. 포털 값이 있는 칸은 무시한다."""
    if supplements is None:
        return student, {}
    applied = {k: v for k, v in supplements.filled().items() if getattr(student, k, None) is None}
    return (student.model_copy(update=applied) if applied else student), applied


def describe(applied: dict[str, float], pending: ParsedGpa | None = None) -> list[str]:
    """맥락 블록 [학생이 알려 준 값] 항목. 예: "전체 평점 3.8 (4.3 만점, 포털 미확인)"."""
    lines = [f"{LABELS[k]} {v:g} ({SCALES[k]:g} 만점, 포털 미확인)" for k, v in applied.items()]
    if pending and pending.field is None:
        lines.append(f"평점 {pending.value:g} (계산에 넣지 않음: {pending.reason}. 학생에게 다시 물어봐)")
    return lines
