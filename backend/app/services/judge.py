"""3상태 판정: 조건 충족(확인된 조건 기준) / 확인 필요 / 미충족

판정은 코드가 한다(AI 호출 없음). 같은 입력이면 항상 같은 결과.
공고는 공유 모델 Scholarship, 조건은 Condition(type · field · op · value · judgeable)을 그대로 읽는다.

조건별 결과(result)
- met: 충족 / unmet: 미충족 / missing: 학생 정보 부족
- manual: 사람이 판단해야 하거나, 코드가 계산하지 못하는 조건

조건 종류(type)별 해석 (※ 😎 확인이 필요한 가정은 ASSUMPTIONS 참고)
- required: 조건에 맞으면 met, 아니면 unmet
- exclude: 조건에 해당하면(= 제외 대상) unmet, 해당하지 않으면 met
- preferred: 조건에 해당하면 met(우대 해당), 아니면 unmet. 최종 상태에는 영향을 주지 않는다

최종 상태: 필수·제외 조건 중 unmet이 있으면 ineligible → 아니면 missing·manual이 있으면
needs_check → 아니면 eligible.
화면 이름(label)은 STATUS_LABELS: 지원 가능 / 확인 전 / 지원 불가 (12/11 프런트와 통일). 조건 하나의 결과는
충족·미충족·정보 부족·직접 확인으로 따로 부른다. 공고마다 사람 확인 조건이 있어 eligible은 드물다.
프런트는 학생이 확인할 조건을 모두 직접 체크하면 화면에서만 "지원 가능"으로 보여 준다(서버 판정은 그대로).
상담 챗봇 맥락 블록과 프롬프트도 이 이름을 그대로 쓴다.

담당: ① 백엔드·판정
"""
from dataclasses import dataclass, replace
from datetime import date
from collections.abc import Mapping
from typing import Any

from app.models import (
    Condition,
    ConditionReason,
    JudgeEvidence,
    JudgeResult,
    JudgeStatus,
    JudgeSummary,
    Scholarship,
)
from app.services.condition_links import alternative_groups, effective_conditions, uncertain_values
from app.services.prerequisites import check_prerequisites

# 😎(공고 추출)에게 확인받아야 하는 해석. 다르면 이 파일의 해당 부분만 고치면 된다.
ASSUMPTIONS = (
    "exclude: 조건에 해당하면 unmet(제외 대상), 해당하지 않으면 met",
    "bool: value가 true(없으면 true)와 학생 값이 같으면 해당",
    "judgeable=false 또는 op=manual 또는 field=other: 코드로 판정하지 않고 manual",
    "exception(예외 조항)이 있는 조건이 unmet이면 단정하지 않고 manual (예외에 해당할 수 있어서)",
    "department의 in/not_in: 학생 학과가 목록과 같거나 목록의 학부명을 포함하면 해당",
    "list 필드(special_status, activities)의 in/not_in: 학생 값 중 하나라도 목록에 있으면 해당",
    "조건 연결표(data/condition_links.json)가 있으면 공고 원문 조건 대신 연결된 판정 규칙으로 판정",
    "택일 묶음(condition_links.json의 groups) 중 하나라도 충족하면 나머지 조건은 최종 상태에 반영하지 않음",
    "연결표의 uncertain_values에 학생 값이 있으면(예: 이공계 해당 여부가 갈리는 학과) 충족·미충족 대신 확인 필요",
)

# True면 예외 조항이 있는 조건의 unmet을 manual(확인 필요)로 낮춘다. 잘못 "미충족"이라 단정하는 것을 막는다.
EXCEPTION_DOWNGRADES_UNMET = True

STATUS_LABELS: dict[str, str] = {
    "eligible": "지원 가능",
    "needs_check": "확인 전",
    "ineligible": "지원 불가",
}

FIELD_LABELS: dict[str, str] = {
    "degree": "학제",
    "enrollment_status": "학적",
    "current_year": "현재 학년",
    "current_semester": "현재 학기",
    "completed_semesters": "전체 이수학기",
    "college": "단과대학",
    "department": "학과",
    "majors": "전공",
    "academic_fields": "전공 계열",
    "gpa_prev": "직전 학기 평점",
    "gpa_total": "전체 평점",
    "gpa_prev_43": "직전 학기 평점(4.3 만점)",
    "gpa_total_43": "전체 평점(4.3 만점)",
    "prev_semester_credits": "직전 학기 이수 학점",
    "current_semester_credits": "이번 학기 수강 학점",
    "is_graduating_semester": "졸업 학기 여부",
    "admission_type": "입학 유형",
    "program_length_years": "소속 과정 수업연한",
    "income_bracket": "학자금 지원구간",
    "birth_date": "생년월일",
    "nationality": "국적",
    "hometown_region": "출신 지역",
    "residence_region": "거주 지역",
    "housing_type": "주거 형태",
    "special_status": "특수 자격",
    "employed": "재직 여부",
    "volunteer_hours": "봉사 시간",
    "activities": "활동",
    "other": "직접 확인",
}

OPERATOR_NAMES = {">=": "gte", "<=": "lte", "==": "eq", "in": "in", "not_in": "not_in", "bool": "bool", "manual": "manual",
                  "between": "between"}


@dataclass
class _Outcome:
    result: str            # met / unmet / missing / manual
    actual: Any = None
    hit: bool | None = None  # 조건에 해당하는지 (met/unmet 계산 전의 값)
    note: str = ""         # manual이 된 이유: "manual" / "mismatch" / "exception" / "uncertain", 학생이 확인했으면 "student"
    waived: bool = False


_DIGIT_HAS_BATCHIM = {"0": True, "1": True, "2": False, "3": True, "4": False,
                      "5": False, "6": True, "7": True, "8": True, "9": False}


def _topic(word: str) -> str:
    """'학부' → '학부는', '2.6' → '2.6은' (받침에 따라 은/는)."""
    last = word.rstrip()[-1:]
    if "가" <= last <= "힣":
        has_batchim = (ord(last) - 0xAC00) % 28 != 0
    elif last in _DIGIT_HAS_BATCHIM:
        has_batchim = _DIGIT_HAS_BATCHIM[last]
    else:
        return f"{word}은(는)"
    return f"{word}{'은' if has_batchim else '는'}"


def _date_text(value: Any) -> str:
    """'2006-05-22' → '2006년 5월 22일'. 날짜가 아니면 그대로."""
    try:
        d = value if isinstance(value, date) else date.fromisoformat(str(value))
    except ValueError:
        return str(value)
    return f"{d.year}년 {d.month}월 {d.day}일"


def _value_text(field: str, value: Any) -> str:
    if field == "birth_date" and value is not None and not isinstance(value, list):
        return _date_text(value)
    if isinstance(value, bool):
        return "예" if value else "아니요"
    if isinstance(value, list):
        return ", ".join(_value_text(field, v) for v in value) if value else "해당 없음"
    if isinstance(value, (int, float)):
        number = f"{value:g}"
        if field.startswith("gpa") and "." not in number:
            number += ".0"
        suffix = {
            "current_semester": "학기",
            "current_year": "학년",
            "completed_semesters": "학기",
            "prev_semester_credits": "학점",
            "current_semester_credits": "학점",
            "income_bracket": "구간",
            "volunteer_hours": "시간",
            "program_length_years": "년",
        }.get(field, "")
        return f"{number}{suffix}"
    return str(value)


def _birth_date_text(cond: Condition) -> str | None:
    """생년월일 조건 문구: '2003년 1월 1일 이후 출생', '1995년 10월 27일~2008년 10월 27일 출생'."""
    value = cond.value
    if cond.op == ">=" and value:
        return f"{_date_text(value)} 이후 출생"
    if cond.op == "<=" and value:
        return f"{_date_text(value)} 이전 출생"
    if cond.op == "between" and isinstance(value, list) and len(value) == 2:
        start, end = value
        if start and end:
            return f"{_date_text(start)}~{_date_text(end)} 출생"
        if start:
            return f"{_date_text(start)} 이후 출생"
        if end:
            return f"{_date_text(end)} 이전 출생"
    return None


def _condition_text(cond: Condition) -> str:
    if cond.field == "birth_date" and (text := _birth_date_text(cond)):
        return text
    value = _value_text(cond.field, cond.value)
    return {
        ">=": f"{value} 이상",
        "<=": f"{value} 이하",
        "==": value,
        "in": f"{value} 중 하나",
        "not_in": f"{value}이(가) 아님",
        "bool": "예" if cond.value in (None, True) else "아니요",
    }.get(cond.op, value)


def _is_number(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _comparable(a: Any, b: Any) -> bool:
    """숫자끼리, 문자끼리, 불리언끼리만 비교한다. 불리언을 숫자로, 문자 "3"을 숫자 3으로 보지 않는다."""
    if _is_number(a) and _is_number(b):
        return True
    return type(a) is type(b)


def _is_in(field: str, actual: Any, values: Any) -> bool:
    options = values if isinstance(values, list) else [values]
    options = [o for o in options if o != ""]  # 빈 문자열은 "" in "컴퓨터과학"처럼 모두에게 해당돼 버리므로 버린다
    if not options:
        raise TypeError("empty options")  # 비교할 값이 없으면 단정하지 않고 manual
    if isinstance(actual, list):  # special_status, activities 처럼 여러 값을 가진 필드
        return any(item in options for item in actual)
    if not any(_comparable(actual, option) for option in options):
        raise TypeError("incomparable types")
    if field == "department" and isinstance(actual, str):
        return any(actual == option or str(option) in actual for option in options)
    return actual in options


def _hits(cond: Condition, actual: Any) -> bool:
    """학생 값이 조건에 해당하는지. 비교할 수 없는 타입이면 TypeError."""
    op, value = cond.op, cond.value
    if op in (">=", "<=", "==") and not _comparable(actual, value):
        raise TypeError("incomparable types")
    if op == ">=":
        return actual >= value
    if op == "<=":
        return actual <= value
    if op == "==":
        return actual == value
    if op == "in":
        return _is_in(cond.field, actual, value)
    if op == "not_in":
        return not _is_in(cond.field, actual, value)
    if op == "bool":
        return bool(actual) == (True if value is None else bool(value))
    if op == "between":
        if not isinstance(value, list) or len(value) != 2 or value == [None, None]:
            raise TypeError("between needs [start, end]")
        start, end = value
        if any(v is not None and not _comparable(actual, v) for v in (start, end)):
            raise TypeError("incomparable types")
        return (start is None or actual >= start) and (end is None or actual <= end)
    raise TypeError(f"unsupported op: {op}")


def _evaluate(cond: Condition, student: Any) -> _Outcome:
    if cond.op == "manual" or not cond.judgeable or cond.field == "other":
        return _Outcome("manual", note="manual")
    actual = getattr(student, cond.field, None)
    if isinstance(actual, date):  # 생년월일: 조건 값('YYYY-MM-DD')과 같은 글자로 비교 (날짜 순서와 같다)
        actual = actual.isoformat()
    if cond.field == "income_bracket" and actual == 11:
        actual = None
    if actual is None:
        return _Outcome("missing")
    try:
        hit = _hits(cond, actual)
    except TypeError:
        return _Outcome("manual", actual=actual, note="mismatch")
    if cond.type == "exclude":
        result = "unmet" if hit else "met"
    else:
        result = "met" if hit else "unmet"
    if result == "unmet" and cond.exception and cond.type != "preferred" and EXCEPTION_DOWNGRADES_UNMET:
        return _Outcome("manual", actual=actual, hit=hit, note="exception")
    return _Outcome(result, actual=actual, hit=hit)


def _resolve_known_exception(scholarship_id: str, index: int, student: Any, out: _Outcome) -> _Outcome:
    if out.note != "exception":
        return out

    key = (scholarship_id, index)
    actual = out.actual

    if key == ("IN-2026-004", 2):
        statuses = getattr(student, "special_status", None)
        if statuses is None:
            return out
        return _Outcome("met" if "차상위" in statuses else "unmet", actual=actual, hit=out.hit)

    if key in (("EX-2026-001", 5), ("EX-2026-009", 2), ("EX-2026-025", 4)):
        return _Outcome("unmet", actual=actual, hit=out.hit)

    if key == ("EX-2026-013", 0):
        return out if getattr(student, "completed_semesters", None) == 4 else _Outcome(
            "unmet", actual=actual, hit=out.hit)

    if key == ("EX-2026-025", 2):
        completed = getattr(student, "completed_semesters", None)
        enrollment = getattr(student, "enrollment_status", None)
        if completed is None or enrollment is None:
            return out
        exception_met = actual == 1 and completed >= 2 and enrollment == "휴학"
        return _Outcome("met" if exception_met else "unmet", actual=actual, hit=out.hit)

    if key == ("EX-2026-025", 3):
        years = getattr(student, "program_length_years", None)
        if years is None:
            return out
        exception_met = (years == 5 and actual <= 4) or (years == 6 and actual <= 5)
        return _Outcome("met" if exception_met else "unmet", actual=actual, hit=out.hit)

    return out


def _is_uncertain(cond: Condition, out: _Outcome, values: list[Any]) -> bool:
    if cond.field == "birth_date":  # 생년월일은 [시작, 끝] 구간 목록 (예: 신청 기간 중 생일이 지나 만 나이가 바뀌는 출생일)
        return any(isinstance(v, list) and len(v) == 2 and v[0] <= out.actual <= v[1] for v in values)
    items = out.actual if isinstance(out.actual, list) else [out.actual]
    if not any(item in values for item in items):
        return False
    if isinstance(out.actual, list) and cond.op == "in" and isinstance(cond.value, list):
        return not any(item in cond.value and item not in values for item in items)
    return True


def _manual_text(cond: Condition) -> str:
    """사람이 확인할 조건(field other·op manual)을 학생에게 보일 문구.

    value가 설명 문장이면 그대로, 숫자 등이면(예: other <= 24 세) 숫자만 보이지 않게 원문 문구(evidence)를 쓴다.
    """
    if isinstance(cond.value, str) and cond.value.strip():
        return cond.value
    return " ".join(cond.evidence.split())


def _label(cond: Condition) -> str:
    if cond.field == "other" or cond.op == "manual":
        return _manual_text(cond)
    return FIELD_LABELS.get(cond.field, cond.field)


def _message(cond: Condition, label: str, out: _Outcome) -> str:
    if out.result == "missing":
        return f"{label} 정보가 없어요."
    if out.note == "manual":
        return "이 조건은 코드로 판정하지 못해요. 공고 원문을 직접 확인해 주세요."
    if out.note == "mismatch":
        return "값을 비교하지 못했어요. 공고 원문을 직접 확인해 주세요."
    if out.note == "student":
        if cond.type == "exclude":
            return "학생이 공고 원문을 보고 제외 대상이 아니라고 확인했어요." if out.result == "met" else "학생이 공고 원문을 보고 제외 대상에 해당한다고 확인했어요."
        return "학생이 공고 원문을 보고 충족한다고 확인했어요." if out.result == "met" else "학생이 공고 원문을 보고 충족하지 않는다고 확인했어요."
    if out.note == "uncertain" and cond.field == "birth_date":
        return "신청 기간 중에 생일이 지나 만 나이가 바뀌어서, 신청하는 날에 따라 결과가 달라져요. 공고 원문의 기준일을 확인해 주세요."
    if out.note == "uncertain":
        return f"{_topic(label + ' ' + _value_text(cond.field, out.actual))} 이 조건에 해당하는지 프로필 정보만으로는 알 수 없어요. 공고 원문과 함께 직접 확인해 주세요."

    actual = _topic(_value_text(cond.field, out.actual))
    target = _condition_text(cond)
    if cond.type == "exclude":
        met = f"{label} {actual} 제외 대상({target})이 아니에요."
        unmet = f"{label} {actual} 제외 대상({target})에 해당해요."
    elif cond.type == "preferred":
        met = f"{label} {actual} 우대 조건({target})에 해당해요."
        unmet = f"{label} {actual} 우대 조건({target})에 해당하지 않아요."
    else:
        met = f"{label} {actual} 기준({target})을 충족해요."
        unmet = f"{label} {actual} 기준({target})을 충족하지 못해요."

    if out.note == "exception":
        base = unmet
        return f"{base} 다만 예외 조항이 있어 직접 확인이 필요해요: {cond.exception}"
    return met if out.result == "met" else unmet


def _check_item(cond: Condition, out: _Outcome) -> str:
    label = FIELD_LABELS.get(cond.field, cond.field)
    if out.result == "missing":
        return f"{label} 정보 없음"
    if cond.field == "other" or cond.op == "manual":
        text = _manual_text(cond)
    else:
        text = " ".join(cond.evidence.split())
    return f"제외 대상: {text}" if cond.type == "exclude" else text


def aggregate_status(reasons: list[ConditionReason]) -> JudgeStatus:
    counted = [r for r in reasons if r.type != "preferred"]
    if any(r.result == "unmet" for r in counted):
        return "ineligible"
    if any(r.result in ("missing", "manual") for r in counted):
        return "needs_check"
    return "eligible"


NO_CONDITIONS_NOTE = "자격 조건을 확인하지 못했어요. 공고 원문에서 확인해 주세요"  # check_items에 들어가지만 조건이 아니라 키가 없다


def check_keys(items: list[str]) -> list[str]:
    """check_items 순서대로 조건 키. 같은 문구가 또 나오면 "#2", "#3"을 붙인다 (프런트 lib/selfCheck.ts와 같은 규칙)."""
    seen: dict[str, int] = {}
    keys = []
    for item in items:
        seen[item] = seen.get(item, 0) + 1
        keys.append(item if seen[item] == 1 else f"{item}#{seen[item]}")
    return keys


def _apply_alternatives(scholarship: Scholarship, raw: list[_Outcome]) -> list[_Outcome]:
    """택일 조건: 하나라도 met이면 나머지는 판정 제외(waived). 원본은 그대로 두고 복사본을 돌려준다."""
    outcomes = [replace(o) for o in raw]
    for indexes in alternative_groups(scholarship):
        if any(outcomes[i].result == "met" for i in indexes):
            for i in indexes:
                if outcomes[i].result != "met":
                    outcomes[i].waived = True
                    if outcomes[i].note == "exception":
                        outcomes[i].result, outcomes[i].note = "unmet", ""
    return outcomes


def _candidates(conditions: list[Condition], outcomes: list[_Outcome]) -> list[int]:
    """check_items에 들어가는 조건의 번호 (판정 제외·우대가 아니고 정보 부족·직접 확인)."""
    return [i for i, (cond, out) in enumerate(zip(conditions, outcomes))
            if not out.waived and cond.type != "preferred" and out.result in ("manual", "missing")]


def judge(
    student: Any, scholarship: Scholarship, *, student_id: str, checks: Mapping[str, str] | None = None,
) -> JudgeResult:
    """checks: 학생이 "직접 확인" 조건을 원문을 보고 확인한 결과 {조건 키: "met" | "unmet"} (services/condition_checks.py).

    직접 확인(manual) 조건에만 반영한다. 정보 부족(missing)은 프로필·포털 값으로만 채우므로 checks가 있어도 바꾸지 않는다.
    조건 키는 checks 없이 판정했을 때의 check_items로 정해서, 확인한 뒤에도 같은 조건은 같은 키를 갖는다.
    """
    conditions = effective_conditions(scholarship)
    uncertain = uncertain_values(scholarship)
    raw: list[_Outcome] = []
    for index, cond in enumerate(conditions):
        out = _evaluate(cond, student)
        out = _resolve_known_exception(scholarship.id, index, student, out)
        if index in uncertain and out.result in ("met", "unmet") and _is_uncertain(cond, out, uncertain[index]):
            out = _Outcome("manual", actual=out.actual, hit=out.hit, note="uncertain")
        raw.append(out)
    base = _apply_alternatives(scholarship, raw)

    # 대전제(정규학기 재학 등)를 먼저 검사한다. 지키지 않았거나 확인할 수 없을 때만 이유가 더해진다.
    prerequisites = check_prerequisites(student, scholarship)
    reasons: list[ConditionReason] = list(prerequisites)
    counted: list[ConditionReason] = list(prerequisites)
    missing: list[str] = []
    for reason in prerequisites:
        if reason.result == "missing" and reason.field not in missing:
            missing.append(reason.field)

    # 조건 키: checks 없이 판정한 check_items 기준 (대전제 정보 없음이 앞에 온다)
    prereq_items = [f"{FIELD_LABELS.get(r.field, r.field)} 정보 없음" for r in prerequisites if r.result == "missing"]
    cand = _candidates(conditions, base)
    keys = check_keys(prereq_items + [_check_item(conditions[i], base[i]) for i in cand])
    key_of = dict(zip(cand, keys[len(prereq_items):]))

    outcomes = base
    if checks:
        confirmed = {i: checks[k] for i, k in key_of.items() if base[i].result == "manual" and checks.get(k) in ("met", "unmet")}
        if confirmed:
            changed = [replace(o) for o in raw]
            for i, value in confirmed.items():
                changed[i] = _Outcome(value, actual=base[i].actual, hit=base[i].hit, note="student")
            outcomes = _apply_alternatives(scholarship, changed)

    for index, (cond, out) in enumerate(zip(conditions, outcomes)):
        label = _label(cond)
        if out.result == "missing" and cond.field not in missing and not out.waived:
            missing.append(cond.field)
        message = _message(cond, label, out)
        if out.waived:
            message += " (택일 조건 중 다른 조건을 충족해 판정에 반영하지 않아요)"
        reason = ConditionReason(
            field=cond.field,
            type=cond.type,
            label=label,
            operator=OPERATOR_NAMES.get(cond.op, cond.op),
            required=cond.value,
            actual=out.actual,
            result=out.result,
            message=message,
            evidence=JudgeEvidence(quote=cond.evidence, page=cond.page, source_id=scholarship.id, file=cond.file),
            waived=out.waived,
            check_key=key_of.get(index),
            checked_by_student=out.note == "student",
        )
        reasons.append(reason)
        if not out.waived:
            counted.append(reason)

    status = aggregate_status(counted)
    results = [r.result for r in counted]
    deciding = [r.result for r in counted if r.type != "preferred"]
    to_check = deciding.count("manual") + deciding.count("missing")
    # 예외 조항 때문에 "확인 필요"로 낮아진 조건은 실제로는 기준을 못 채운 것이라, "자동 판정 조건 모두 충족"이라고 하지 않는다.
    lowered_by_exception = any(
        out.note == "exception" and not out.waived and cond.type != "preferred" for cond, out in zip(conditions, outcomes)
    )
    no_conditions_note: list[str] = []
    if status == "eligible" and not any(c.type != "preferred" for c in conditions):
        # 판정할 자격 조건이 하나도 없으면(조건을 읽지 못했거나 우대 조건뿐) 모두에게 "지원 가능"이 나오지 않게 한다.
        status = "needs_check"
        to_check += 1
        no_conditions_note = [NO_CONDITIONS_NOTE]
    return JudgeResult(
        student_id=student_id,
        scholarship_id=scholarship.id,
        scholarship_name=scholarship.name,
        status=status,
        label=STATUS_LABELS[status],
        summary=JudgeSummary(
            met=results.count("met"),
            unmet=results.count("unmet"),
            missing=results.count("missing"),
            manual=results.count("manual"),
            waived=len(reasons) - len(counted),
            total=len(reasons),
            to_check=to_check,
            auto_cleared=(status == "needs_check" and "unmet" not in deciding and "missing" not in deciding
                          and to_check > 0 and "met" in deciding and not lowered_by_exception),
        ),
        reasons=reasons,
        missing_fields=missing,
        check_items=no_conditions_note + [f"{FIELD_LABELS.get(r.field, r.field)} 정보 없음" for r in prerequisites if r.result == "missing"] + [
            _check_item(cond, out) for cond, out in zip(conditions, outcomes)
            if not out.waived and cond.type != "preferred" and out.result in ("manual", "missing")
        ],
    )
