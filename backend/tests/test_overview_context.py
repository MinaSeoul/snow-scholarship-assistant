"""목록 상담 맥락 블록(build_overview_context) 테스트. 형식은 studio/counsel/overview_agent.md 「받는 정보」와 같다."""
from types import SimpleNamespace

from app.services.judge import STATUS_LABELS
from app.services.listing import build_list
from app.services.mock_portal import get_student
from app.services.scholarships import get_scholarship, load_scholarships
from app.snowchat.messages import (
    build_counsel_messages,
    build_overview_context,
    overview_profile_fields,
    overview_imminent,
    overview_prep,
)


def dday(deadline: str, label: str, closed: bool = False):
    return SimpleNamespace(deadline=deadline, label=label, closed=closed)


def item(sid: str, status: str, label: str, *, checks=(), auto=False, unmet=0, school=None, foundation=None,
         rolling=False, closed=False, amount="100만원", name=None, missing=()):
    return SimpleNamespace(
        scholarship_id=sid, name=name or f"장학금 {sid}", status=status, label=label,
        summary=SimpleNamespace(auto_cleared=auto, unmet=unmet), rolling=rolling, closed=closed, amount=amount,
        dday_school=school, dday_foundation=foundation, check_items=list(checks),
        missing_fields=list(missing),
    )


def test_block_lines_follow_prompt_format():
    items = [
        item("A", "needs_check", "확인 전", checks=["지도교수 추천"], auto=True,
             school=dday("2026-12-15", "D-5"), foundation=dday("2026-12-20", "D-10")),
        item("B", "needs_check", "확인 전", checks=["전체 평점 정보 없음", "대면 연수 참여"],
             missing=["gpa_total"], foundation=dday("2026-12-11", "D-1")),
        item("C", "ineligible", "지원 불가", unmet=2, rolling=True, amount=None),
    ]
    block = build_overview_context(items, today="2026-12-10", prep={"A": "자소서·계획서 없음 · 추천서 필수 · 학적 재학생만"})
    assert block.splitlines() == [
        "[상담 범위] 맞춤 목록",
        "[기준일] 2026-12-10",
        "[내 판정 요약] 확인 전 2 · 지원 불가 1",
        "[마감 임박] 7일 안, 마감 빠른 순",
        "- 장학금 B | B | 확인 전 | 재단 D-1 (2026-12-11)",
        "- 장학금 A | A | 확인 전 · 내 조건 충족 | 교내 D-5 (2026-12-15)",
        "[장학금 목록]",
        "- 장학금 A | A | 확인 전 · 내 조건 충족 | 교내 D-5 (2026-12-15) | 100만원 | "
        "자소서·계획서 없음 · 추천서 필수 · 학적 재학생만 | 확인할 것 1개: 직접 확인 1: 지도교수 추천",
        "- 장학금 B | B | 확인 전 | 재단 D-1 (2026-12-11) | 100만원 | - | "
        "확인할 것 2개: 정보 없음: 전체 평점, 직접 확인 1: 대면 연수 참여",
        "- 장학금 C | C | 지원 불가 | 상시 | - | - | 미충족 조건 2개",
        "[기타 확인 사항] 없음",
        "[프로필에서 입력할 정보] 없음",  # 포털 칸(평점)은 묻지 않는다
    ]


def test_closed_items_and_closed_deadlines_are_left_out():
    items = [
        item("OLD", "needs_check", "확인 전", closed=True),
        item("A", "needs_check", "확인 전", school=dday("2026-12-01", "마감", closed=True),
             foundation=dday("2026-12-20", "D-10")),
    ]
    block = build_overview_context(items, today="2026-12-10")
    assert "OLD" not in block
    assert "[내 판정 요약] 확인 전 1" in block
    assert "재단 D-10 (2026-12-20)" in block and "교내" not in block


def test_long_check_lists_are_shortened():
    checks = [f"직접 확인 조건 {n} " + "가" * 60 for n in range(5)]
    block = build_overview_context([item("A", "needs_check", "확인 전", checks=checks)], today="2026-12-10")
    line = next(x for x in block.splitlines() if x.startswith("- "))
    assert "확인할 것 5개:" in line and line.endswith(" 외 2개")
    assert line.count("…") == 3


def test_profile_fields_count_only_profile_inputs_of_needs_check_items():
    items = [
        item("A", "needs_check", "확인 전", missing=["special_status", "income_bracket", "income_bracket"]),
        item("B", "needs_check", "확인 전", missing=["income_bracket", "gpa_total", "enrollment_status"]),
        item("C", "ineligible", "지원 불가", missing=["housing_type"]),
    ]
    # 같은 공고에서 두 번 나와도 1건, 포털 칸(평점·학적)과 미충족 공고는 세지 않는다. 많은 순
    assert overview_profile_fields(items) == [("학자금 지원구간", 2), ("특수 자격", 1)]
    assert overview_profile_fields([item("A", "needs_check", "확인 전", missing=["gpa_total_43"])]) == []


def test_profile_fields_block_lists_every_field():
    block = build_overview_context(
        [item("A", "needs_check", "확인 전", missing=["income_bracket"]),
         item("B", "needs_check", "확인 전", missing=["income_bracket", "housing_type"])],
        today="2026-12-10", scope="캘린더",
    )
    assert "[상담 범위] 캘린더" in block
    assert block.endswith("[프로필에서 입력할 정보] 학자금 지원구간 (확인 전 2건), 주거 형태 (확인 전 1건)")


def test_imminent_keeps_only_the_next_seven_days_in_deadline_order():
    items = [
        item("FAR", "needs_check", "확인 전", foundation=dday("2026-12-31T18:00:00+09:00", "D-21")),
        item("D3", "eligible", "지원 가능", school=dday("2026-12-13T18:00:00+09:00", "D-3")),
        item("D7", "ineligible", "지원 불가", school=dday("2026-12-17T09:00:00+09:00", "D-7")),
        item("D1", "needs_check", "확인 전", school=dday("2026-12-11T18:00:00+09:00", "D-1"),
             foundation=dday("2026-12-30T18:00:00+09:00", "D-20")),
        item("PAST", "needs_check", "확인 전", school=dday("2026-12-09T18:00:00+09:00", "마감", closed=True)),
        item("ROLL", "needs_check", "확인 전", rolling=True, school=dday("2026-12-12T18:00:00+09:00", "D-2")),
    ]
    assert [i.scholarship_id for i in overview_imminent(items, "2026-12-10")] == ["D1", "D3", "D7"]
    block = build_overview_context(items[:1], today="2026-12-10")
    assert "[마감 임박] 없음" in block


def prep_of(sid: str) -> str:
    return overview_prep(get_scholarship(sid))


def test_prep_reads_documents_forms_and_enrollment_conditions():
    # essay라는 말만 있는 온라인 지원서 · 선택 추천서
    assert prep_of("EX-2026-025") == "자소서·계획서 필요 · 추천서 선택 · 학적 공고에 조건 없음"
    # 재학·휴학 모두 받는 공고
    assert prep_of("EX-2026-018") == "자소서·계획서 필요 · 추천서 필수 · 학적 휴학생도 가능"
    # 휴학예정자 지원 불가
    assert prep_of("EX-2026-026").endswith("학적 휴학생 제외")
    # 서류 목록이 "원문 확인"뿐이면 없음이라고 하지 않는다
    assert prep_of("EX-2026-002").startswith("자소서·계획서 알 수 없음 · 추천서 알 수 없음")
    # 별도 신청 절차 없음
    assert prep_of("IN-2026-005") == "자소서·계획서 없음 · 추천서 없음 · 학적 재학생만"
    # 학적 조건은 기타 조건(사람 확인)에만 있음
    assert prep_of("EX-2026-019").endswith("학적 직접 확인")


def test_real_list_builds_a_block_with_only_known_names():
    loaded = load_scholarships()
    listing = build_list(get_student("VS-0008"), "VS-0008", loaded.items, warnings=loaded.warnings)
    open_items = [i for i in listing.items if not i.closed]
    prep = {s.id: overview_prep(s) for s in loaded.items}
    block = build_overview_context(listing.items, today="2026-12-10", prep=prep)
    lines = block.splitlines()
    rows = lines[lines.index("[장학금 목록]") + 1:]
    rows = [x for x in rows if x.startswith("- ")]
    assert len(rows) == len(open_items)
    assert all(x.split(" | ")[1] in {i.scholarship_id for i in open_items} for x in rows)
    assert all(x.split(" | ")[5].startswith("자소서·계획서 ") for x in rows)
    # 판정 칸은 판정 이름(judge.STATUS_LABELS)과 "· 내 조건 충족"만
    labels = set(STATUS_LABELS.values())
    assert all(x.split(" | ")[2].removesuffix(" · 내 조건 충족") in labels for x in rows)
    messages = build_counsel_messages(block, "뭐부터 준비해요?")
    assert messages[0]["content"].endswith("\n\n[학생 질문] 뭐부터 준비해요?")


def test_extra_notes_block_lists_open_items_in_list_order():
    items = [item("A", "needs_check", "확인 전"), item("OLD", "needs_check", "확인 전", closed=True),
             item("B", "eligible", "지원 가능")]
    notes = {"B": ["- [일정 변경] 재단 마감이 12/24로 연장됐어요"], "A": ["- [제출 서류] 통장 사본 추가", "- [기타] 면접 없음"],
             "OLD": ["- [기타] 마감 지난 공고"], "NONE": ["- [기타] 목록에 없는 공고"]}
    lines = build_overview_context(items, today="2026-12-10", notes=notes).splitlines()
    start = lines.index("[기타 확인 사항]")
    assert lines[start + 1:start + 4] == [
        "- 장학금 A | A | [제출 서류] 통장 사본 추가",
        "- 장학금 A | A | [기타] 면접 없음",
        "- 장학금 B | B | [일정 변경] 재단 마감이 12/24로 연장됐어요",
    ]
    assert lines[start + 4].startswith("[프로필에서 입력할 정보]")
