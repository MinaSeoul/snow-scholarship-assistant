"""사람이 확인할 조건(field other·op manual)의 문구: 숫자 value만 보이지 않고 원문 문구가 보여야 한다."""
from app.services.judge import judge
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship


def test_numeric_manual_conditions_show_the_evidence_not_the_number():
    # EX-2026-004: other <= 24 (세), other >= 2 (자녀 순위) → 예전에는 "24", "2"로 보였다
    result = judge(get_student("VS-0008"), get_scholarship("EX-2026-004"), student_id="VS-0008")
    labels = [r.label for r in result.reasons]
    assert "24" not in labels and "2" not in labels
    assert "만 24세 이하의 둘째아 이상 자녀" in labels
    assert "만 24세 이하의 둘째아 이상 자녀" in result.check_items
    assert not any(item.strip().isdigit() for item in result.check_items)


def test_text_manual_conditions_keep_their_value():
    # 설명 문장으로 된 value는 그대로 쓴다
    result = judge(get_student("VS-0008"), get_scholarship("EX-2026-025"), student_id="VS-0008")
    assert any(r.label == "2년간 재단 연수 프로그램 대면 참여 가능자" for r in result.reasons)
