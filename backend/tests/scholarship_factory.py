"""테스트용 공고·학생 만들기 (공고는 공유 모델 Scholarship 형식)

담당: ① 백엔드·판정
"""
from types import SimpleNamespace
from typing import Any

from app.models import Scholarship

TZ = "+09:00"


def cond(field: str, op: str, value: Any, *, type: str = "required", judgeable: bool = True,
         exception: str | None = None) -> dict:
    data = {
        "type": type, "field": field, "op": op, "value": value,
        "judgeable": judgeable, "evidence": "원문 문구", "page": 1,
    }
    if exception:
        data["exception"] = exception
    return data


def manual(text: str, *, type: str = "required") -> dict:
    return cond("other", "manual", text, type=type, judgeable=False)


def make(conditions: list[dict], *, sid: str = "X-1", source: str = "internal",
         school: str | None = None, foundation: str | None = None, status: str = "approved",
         documents: list[dict] | None = None) -> Scholarship:
    return Scholarship.model_validate(
        {
            "id": f"DEMO-{sid}", "source": source, "name": f"공고 {sid}", "group_id": f"G-{sid}",
            "organization": "테스트", "category": "성적",
            "deadlines": {"school": school, "foundation": foundation},
            "conditions": conditions, "documents": documents or [],
            "review": {"status": status},
        }
    )


def student(**overrides: Any) -> SimpleNamespace:
    base = dict(
        degree="학부", enrollment_status="재학", current_semester=5, completed_semesters=4,
        department="컴퓨터과학전공",
        gpa_prev=4.0, gpa_total=3.9, prev_semester_credits=16, is_graduating_semester=False,
        admission_type="신입", income_bracket=3, hometown_region="서울특별시", residence_region="서울특별시",
        housing_type="자취", special_status=[], employed=False, volunteer_hours=12, activities=[],
    )
    base.update(overrides)
    return SimpleNamespace(**base)
