"""judge.py의 공고별 예외 규칙이 가리키는 조건이 그대로인지 확인한다

judge.py의 _resolve_known_exception은 예외 조건을 (공고 id, 조건 번호)로 지정해 판정한다.
공고 JSON에서 조건이 추가·삭제되거나 순서가 바뀌면 규칙이 엉뚱한 조건에 적용된다.
그래서 각 규칙이 가리키는 조건의 원문 문구를 여기에 고정해 두고, 번호가 밀리면 이 테스트가 실패하게 한다.

새 규칙을 judge.py에 추가하면 (공고 id, 번호)를 아래 PINNED에도 원문 문구와 함께 적어야 한다.
(적지 않으면 test_every_rule_key_in_judge_is_pinned가 실패한다.)

담당: ① 백엔드·판정
"""
import re
from pathlib import Path

import pytest

from app.services import judge as judge_module
from app.services.scholarships import get_scholarship_from_files

# (공고 id, 조건 번호) → (field, op, value, 원문 문구(evidence)에 들어 있어야 하는 문구)
# 같은 문장이 여러 조건으로 나뉜 공고(EX-2026-025)는 원문 문구만으로는 번호가 한 칸 밀려도 구분되지 않아서 field·op·value도 함께 고정한다.
PINNED: dict[tuple[str, int], tuple[str, str, object, str]] = {
    ("IN-2026-004", 2): ("income_bracket", "<=", 3, "차상위계층 혹은 1~3구간"),
    ("EX-2026-001", 5): ("enrollment_status", "==", "재학", "재학증명서"),
    ("EX-2026-009", 2): ("degree", "==", "학부", "대학원 및 외국대학, 외국계대학 제외"),
    ("EX-2026-013", 0): ("completed_semesters", ">=", 4, "(4학기 재학생 혹은 4학기 이수한 복학예정자)"),
    ("EX-2026-025", 2): ("current_year", ">=", 2, "학부 2, 3 학년이며 2 개 학기 이상 이수자"),
    ("EX-2026-025", 3): ("current_year", "<=", 3, "학부 2, 3 학년이며 2 개 학기 이상 이수자"),
    ("EX-2026-025", 4): ("completed_semesters", ">=", 2, "2 개 학기 이상 이수자"),
}


def matches(condition, pin) -> bool:
    field, op, value, evidence = pin
    text = " ".join((condition.evidence or "").split())
    return condition.field == field and condition.op == op and condition.value == value and evidence in text


_KEY = re.compile(r'\(\s*"((?:IN|EX)-\d{4}-\d{3})"\s*,\s*(\d+)\s*\)')


def _keys_in_judge_source() -> set[tuple[str, int]]:
    """_resolve_known_exception 함수 본문에서 (공고 id, 번호) 쌍을 모두 찾는다."""
    source = Path(judge_module.__file__).read_text(encoding="utf-8")
    start = source.index("def _resolve_known_exception")
    end = source.index("\ndef ", start + 1)
    return {(sid, int(index)) for sid, index in _KEY.findall(source[start:end])}


@pytest.mark.parametrize(("key", "expected"), sorted(PINNED.items()))
def test_rule_points_at_the_same_condition(key, expected):
    scholarship_id, index = key
    scholarship = get_scholarship_from_files(scholarship_id)
    assert scholarship is not None, f"{scholarship_id} 공고를 읽지 못했어요"
    assert index < len(scholarship.conditions), (
        f"{scholarship_id}의 조건이 {len(scholarship.conditions)}개로 줄어 {index}번이 없어요. "
        "judge.py의 _resolve_known_exception 규칙을 확인해 주세요"
    )
    condition = scholarship.conditions[index]
    assert matches(condition, expected), (
        f"{scholarship_id} {index}번 조건이 바뀌었어요. 번호가 밀렸다면 judge.py의 규칙 번호를 고쳐 주세요. "
        f"기대: {expected} / "
        f"실제: field={condition.field!r} op={condition.op!r} value={condition.value!r} "
        f"evidence={' '.join((condition.evidence or '').split())!r}"
    )


def test_pin_detects_shifted_numbers():
    """조건이 하나 끼어들어 번호가 밀리면 고정이 실제로 실패하는지 (같은 문장으로 나뉜 EX-2026-025 포함)"""
    for scholarship_id in {sid for sid, _ in PINNED}:
        conditions = list(get_scholarship_from_files(scholarship_id).conditions)
        shifted = [conditions[0], *conditions]  # 맨 앞에 조건 하나가 끼어든 경우
        for (sid, index), pin in PINNED.items():
            if sid == scholarship_id and index > 0:
                assert not matches(shifted[index], pin), f"{sid} {index}번: 번호가 밀려도 고정이 걸리지 않아요"


def test_every_rule_key_in_judge_is_pinned():
    in_judge = _keys_in_judge_source()
    assert in_judge, "judge.py에서 규칙 번호를 하나도 찾지 못했어요. 이 테스트의 찾기 방식을 확인해 주세요"
    assert in_judge == set(PINNED), (
        f"judge.py에만 있음: {sorted(in_judge - set(PINNED))}, 이 테스트에만 있음: {sorted(set(PINNED) - in_judge)}. "
        "규칙을 추가·삭제했다면 PINNED도 같이 고쳐 주세요"
    )
