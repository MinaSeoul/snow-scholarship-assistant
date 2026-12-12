"""공고 데이터의 문항 요약(essays[].summary) 확인

화면의 「이 문항의 평가 요소」 첫 항목은 점검을 돌리기 전에도 짧은 명사구로 보여야 해서,
문항 원문이 있는 공고 문항에는 미리 만든 요약이 있어야 한다.

담당: ③ SNOWCHAT
"""
from app.services import scholarships


def _essays():
    for s in scholarships.load_scholarships_from_files().items:
        for i, e in enumerate(s.application.essays if s.application else []):
            yield s.id, i, e


def test_every_essay_has_a_short_summary():
    missing, too_long, sentence = [], [], []
    for sid, i, e in _essays():
        summary = (e.summary or "").strip()
        if not summary:
            missing.append(f"{sid}#{i}")
        elif len(summary) > 40:
            too_long.append(f"{sid}#{i}")
        elif summary.endswith(("다", "요", "오", "니다", "시기 바랍니다")):
            sentence.append(f"{sid}#{i}: {summary}")
    assert not missing, f"문항 요약이 없어요: {missing}"
    assert not too_long, f"문항 요약이 너무 길어요(40자 이내): {too_long}"
    assert not sentence, f"문항 요약이 문장이에요(명사구로): {sentence}"


def test_myeongdohoe_academic_plan_summary_keeps_the_condition():
    summaries = {(sid, i): e.summary for sid, i, e in _essays()}
    assert summaries[("EX-2026-023", 2)] == "구체적인 학업 계획(석·박사는 연구 계획 포함)"
