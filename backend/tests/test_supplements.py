"""보충값: 평점 꺼내기·척도·포털 값 우선

담당: ③ SNOWCHAT
"""
import pytest
from pydantic import ValidationError

from app.services.supplements import ParsedGpa, Supplements, apply_supplements, describe, merge, parse_gpa
from profile_factory import profile


@pytest.mark.parametrize("question, asked, expected", [
    ("전체 평점 3.8/4.3이에요", False, ParsedGpa(3.8, "gpa_total_43")),
    ("평점 4.3 만점 기준 3.8", False, ParsedGpa(3.8, "gpa_total_43")),
    ("학점은 3.9 / 4.5예요", False, ParsedGpa(3.9, "gpa_total")),
    ("3.8이에요", True, ParsedGpa(3.8, None, "4.3 만점인지 4.5 만점인지 확인 필요")),
    ("4.4요", True, ParsedGpa(4.4, "gpa_total")),
    ("지난 학기 평점 3.8/4.3", False, ParsedGpa(3.8, None, "학기 평점인지 전체 평점인지 확인 필요")),
    ("평점 3.5에서 3.8 사이", False, ParsedGpa(3.5, None, "숫자가 여러 개예요")),
    ("평점 4.4/4.3", False, ParsedGpa(4.4, None, "4.3 만점보다 커요")),
])
def test_parse_gpa(question, asked, expected):
    assert parse_gpa(question, asked=asked) == expected


@pytest.mark.parametrize("question, asked", [
    ("3.8이에요", False),           # 평점을 묻지 않았고 평점 이야기도 없음
    ("평점 기준이 뭐예요?", False),  # 숫자 없음
    ("15학점 들었어요", True),       # 소수 없는 숫자는 평점으로 보지 않음
])
def test_not_a_gpa(question, asked):
    assert parse_gpa(question, asked=asked) is None


def test_portal_value_is_never_overwritten():
    student = profile(gpa_total=3.0, gpa_total_43=None)
    updated, applied = apply_supplements(student, Supplements(gpa_total=4.0, gpa_total_43=3.8))
    assert applied == {"gpa_total_43": 3.8}
    assert updated.gpa_total == 3.0 and updated.gpa_total_43 == 3.8
    assert student.gpa_total_43 is None  # 원본은 그대로


def test_unknown_field_and_range_are_rejected():
    with pytest.raises(ValidationError):
        Supplements(income_bracket=1)
    with pytest.raises(ValidationError):
        Supplements(gpa_total_43=4.4)


def test_merge_and_describe():
    sup = merge(Supplements(gpa_total=3.9), ParsedGpa(3.8, "gpa_total_43"))
    assert sup.filled() == {"gpa_total": 3.9, "gpa_total_43": 3.8}
    assert merge(sup, ParsedGpa(3.7, None, "x")) == sup
    assert describe({"gpa_total_43": 3.8}) == ["전체 평점 3.8 (4.3 만점, 포털 미확인)"]
    assert "다시 물어봐" in describe({}, ParsedGpa(3.8, None, "척도 확인 필요"))[0]
