"""포털 학생 정보 가져오기: 포털 항목(PortalRecord) → SSA 학생 프로필(VirtualStudent)

계획서 C(포털 학생 정보 확대)의 서버 쪽이다. 실제 학교 포털과는 연결할 수 없어서 가상 포털(/mock-portal)이 같은 모양의
기록을 내려 주고, 실제 연동이 허용되면 같은 모양으로 들어온 값을 이 함수가 바꾼다.

원칙 (개인정보)
- **동의하지 않으면 아무것도 처리하지 않는다**: consent가 false면 기록을 읽지도 않고 일반 검색 모드(profile 없음)로 답한다.
- **받지 않는 것**: 주민등록번호, 상세 주소. 요청에 들어 있으면 거절한다.
- **주소는 시·도와 시·군·구까지만 남긴다** (기존 가상 학생의 residence_region 관례). 도로명·번호·동호수는 버린다.
- 이 모듈은 아무것도 저장하거나 기록(log)하지 않는다. 변환 결과만 돌려준다.
- 포털이 주지 않는 항목(소득구간·국적·특수 자격·재직·활동 등)은 비워 둔다 → 판정에서 "정보 부족"이 된다.

담당: ① 백엔드·판정 (화면·동의 안내는 💗)
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.models import ScholarshipHistoryItem, VirtualStudent

ACADEMICS_PATH = Path(__file__).resolve().parents[3] / "data" / "sookmyung_academics.json"
FIELD_ORDER = ["인문", "자연", "예체능"]
PROGRAM_LENGTH_YEARS = {"약학부": 6}  # 그 밖의 학부는 4년 (eval/generate_students.py와 같은 규칙)
DEFAULT_PROGRAM_LENGTH_YEARS = 4
REGION_PARTS = 2  # 주소에서 남기는 단위 수: 1 = 시·도, 2 = 시·도 + 시·군·구 (팀 결정 전, 기존 가상 학생 관례)
REGION_SUBDIVISION_SUFFIXES = ("시", "군", "구")

# 받지 않는 항목의 이름 (이 이름이 요청에 있으면 거절한다)
REFUSED_KEYS = {
    "resident_registration_number", "resident_number", "rrn", "ssn", "id_number", "ssn_prefix",
    "주민등록번호", "주민번호", "주민번호_앞자리", "detail_address", "address_detail", "상세주소",
}

NOT_PROVIDED_BY_PORTAL = [
    "income_bracket", "nationality", "hometown_region", "housing_type", "special_status", "employed", "activities",
    "admission_type",
]


class PortalRecord(BaseModel):
    """포털이 주는 학생 한 명의 항목 (계획서 C의 포털 항목표)."""

    model_config = ConfigDict(extra="forbid")

    student_number: str = Field(description="학번. 가상 포털은 VS-0001 형식")
    name: str = Field(min_length=1, description="성명")
    program: Literal["학사", "석사", "박사", "석박사통합"] | None = Field(default=None, description="과정. 비우면 학제를 모르는 것으로 봐요")
    college: str | None = Field(default=None, description="소속 단과대")
    department: str | None = Field(default=None, description="학과(부)")
    grade: int | None = Field(default=None, ge=1, le=6, description="학년")
    current_semester: int | None = Field(default=None, ge=1, le=12, description="현재 학기")
    completed_semesters: int | None = Field(default=None, ge=0, le=12, description="이수 학기")
    enrollment_status: Literal["재학", "휴학", "수료", "졸업"] | None = Field(default=None, description="학적 상태")
    majors: list[str] | None = Field(default=None, description="전공 선택 (복수전공 포함)")
    email: str | None = Field(default=None, description="이메일 주소")
    birth_date: date | None = Field(default=None, description="생년월일 (YYYY-MM-DD). 나이 조건 판정에 써요. 주민등록번호는 받지 않아요")
    residence_address: str | None = Field(default=None, description="현재 거주지 주소. 시·도와 시·군·구까지만 남기고 나머지는 버려요")
    gpa_prev: float | None = Field(default=None, description="직전 학기 평점 (4.5 만점)")
    gpa_total: float | None = Field(default=None, description="전체 평점 (4.5 만점)")
    gpa_prev_43: float | None = Field(default=None, description="직전 학기 평점 (4.3 만점)")
    gpa_total_43: float | None = Field(default=None, description="전체 평점 (4.3 만점)")
    prev_semester_credits: float | None = Field(default=None, description="직전 학기 이수 학점")
    current_semester_credits: float | None = Field(default=None, description="현재 수강 중인 강의의 학점 합")
    volunteer_hours: float | None = Field(default=None, description="사회봉사 이력 시간 합")
    scholarship_history: list[ScholarshipHistoryItem] | None = Field(default=None, description="장학금 수혜 이력")
    expected_graduation: str | None = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$", description="졸업 예정 시기 (YYYY-MM)")

    @model_validator(mode="before")
    @classmethod
    def _refuse_sensitive_keys(cls, data: Any) -> Any:
        if isinstance(data, dict):
            found = sorted(k for k in data if str(k).lower() in REFUSED_KEYS)
            if found:
                raise ValueError("주민등록번호와 상세 주소는 받지 않아요: " + ", ".join(found))
        return data


@dataclass
class ImportOutcome:
    profile: VirtualStudent
    not_provided: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


class PortalImportError(ValueError):
    """변환할 수 없는 값. issues는 (항목, 이유) 목록."""

    def __init__(self, issues: list[tuple[str, str]]):
        super().__init__("; ".join(f"{name}: {why}" for name, why in issues))
        self.issues = issues


# ---------- 학과 사전 ----------

@lru_cache(maxsize=1)
def _catalog() -> dict[str, tuple[str, str, list[str]]]:
    """전공 이름 → (단과대, 학과, 계열 목록)."""
    data = json.loads(ACADEMICS_PATH.read_text(encoding="utf-8"))
    return {
        major: (college, department, info["academic_fields"])
        for college, departments in data.items()
        for department, info in departments.items()
        for major in info["majors"]
    }


def academic_fields_for(majors: list[str] | None) -> list[str] | None:
    """전공 목록의 계열 (모든 전공이 사전에 있을 때만, 아니면 None)."""
    if not majors:
        return None
    catalog = _catalog()
    if any(major not in catalog for major in majors):
        return None
    return sorted({f for major in majors for f in catalog[major][2]}, key=FIELD_ORDER.index)


# ---------- 주소 ----------

def region_from_address(address: str | None) -> str | None:
    """주소에서 시·도(+ 시·군·구)만 남긴다. 도로명·번호·동호수는 버린다."""
    tokens = (address or "").split()
    if not tokens:
        return None
    kept = tokens[:1]
    if REGION_PARTS >= 2 and len(tokens) >= 2 and tokens[1].endswith(REGION_SUBDIVISION_SUFFIXES):
        kept.append(tokens[1])
    return " ".join(kept)


# ---------- 졸업 예정 시기 ----------
# 학기: 1학기 3~8월, 2학기 9월~다음 해 2월. 졸업은 8월(전기·후기)과 2월에 한다.

def _term(today: date) -> tuple[tuple[int, int], tuple[int, int]]:
    """오늘이 속한 학기의 (시작 (년, 월), 끝 (년, 월))."""
    if 3 <= today.month <= 8:
        return (today.year, 3), (today.year, 8)
    if today.month >= 9:
        return (today.year, 9), (today.year + 1, 2)
    return (today.year - 1, 9), (today.year, 2)


def _ym(text: str) -> tuple[int, int]:
    year, month = text.split("-")
    return int(year), int(month)


def is_graduating(expected: str | None, today: date) -> tuple[bool | None, str | None]:
    """(이번 학기 졸업 예정인가, 경고). 졸업 예정 시기를 모르면 (None, None)."""
    if not expected:
        return None, None
    start, end = _term(today)
    ym = _ym(expected)
    if ym < start:
        return None, "졸업 예정 시기가 이미 지나 있어서 이번 학기 졸업 여부를 정하지 않았어요"
    return ym <= end, None


def expected_graduation_text(graduating: bool | None, today: date) -> str | None:
    """(가상 포털용) 이번 학기 졸업 여부를 졸업 예정 시기로 되돌린다."""
    if graduating is None:
        return None
    _, (year, month) = _term(today)
    if not graduating:  # 다음 학기 졸업
        year, month = (year + 1, 2) if month == 8 else (year, 8)
    return f"{year:04d}-{month:02d}"


# ---------- 변환 ----------

def _issues(exc: ValidationError) -> list[tuple[str, str]]:
    return [(".".join(str(part) for part in e["loc"]) or "record", e["msg"]) for e in exc.errors()]


def convert(record: PortalRecord, *, today: date) -> ImportOutcome:
    """포털 기록을 학생 프로필로. 값이 프로필 규칙에 맞지 않으면 PortalImportError."""
    warnings: list[str] = []
    graduating, warning = is_graduating(record.expected_graduation, today)
    if warning:
        warnings.append(warning)
    fields = academic_fields_for(record.majors)
    if record.majors and fields is None:
        warnings.append("학과 사전에 없는 전공이 있어서 전공 계열을 정하지 않았어요")
    undergraduate = record.program == "학사"
    degree = None if record.program is None else ("학부" if undergraduate else "대학원")
    data = {
        "student_id": record.student_number,
        "display_name": record.name,
        "demo_only": record.student_number.startswith("VS-"),
        "email": record.email,
        "birth_date": record.birth_date,
        "degree": degree,
        "enrollment_status": record.enrollment_status,
        "current_year": record.grade,
        "current_semester": record.current_semester,
        "completed_semesters": record.completed_semesters,
        "college": record.college,
        "department": record.department,
        "majors": record.majors,
        "academic_fields": fields,
        "gpa_prev": record.gpa_prev,
        "gpa_total": record.gpa_total,
        "gpa_prev_43": record.gpa_prev_43,
        "gpa_total_43": record.gpa_total_43,
        "prev_semester_credits": record.prev_semester_credits,
        "current_semester_credits": record.current_semester_credits,
        "is_graduating_semester": graduating,
        # 기존 가상 학생 데이터의 규칙: 학제와 상관없이 학과를 알면 그 학과의 수업연한 (약학부 6, 그 밖은 4)
        "program_length_years": (
            PROGRAM_LENGTH_YEARS.get(record.department, DEFAULT_PROGRAM_LENGTH_YEARS) if record.department else None
        ),
        "residence_region": region_from_address(record.residence_address),
        "volunteer_hours": record.volunteer_hours,
        "scholarship_history": (
            [item.model_dump() for item in record.scholarship_history] if record.scholarship_history is not None else None
        ),
    }
    try:
        profile = VirtualStudent.model_validate(data)
    except ValidationError as exc:
        raise PortalImportError(_issues(exc)) from exc
    not_provided = list(NOT_PROVIDED_BY_PORTAL)
    return ImportOutcome(profile=profile, not_provided=not_provided, warnings=warnings)


def to_portal_record(student: VirtualStudent, *, today: date) -> PortalRecord:
    """(가상 포털용) 학생 프로필을 포털 항목 모양으로. 포털이 주지 않는 항목은 빠진다."""
    return PortalRecord(
        student_number=student.student_id,
        name=student.display_name,
        program={"학부": "학사", "대학원": "석사"}.get(student.degree or ""),
        college=student.college,
        department=student.department,
        grade=student.current_year,
        current_semester=student.current_semester,
        completed_semesters=student.completed_semesters,
        enrollment_status=student.enrollment_status,
        majors=student.majors,
        email=student.email,
        birth_date=student.birth_date,
        residence_address=student.residence_region,
        gpa_prev=student.gpa_prev,
        gpa_total=student.gpa_total,
        gpa_prev_43=student.gpa_prev_43,
        gpa_total_43=student.gpa_total_43,
        prev_semester_credits=student.prev_semester_credits,
        current_semester_credits=student.current_semester_credits,
        volunteer_hours=student.volunteer_hours,
        scholarship_history=student.scholarship_history,
        expected_graduation=expected_graduation_text(student.is_graduating_semester, today),
    )
