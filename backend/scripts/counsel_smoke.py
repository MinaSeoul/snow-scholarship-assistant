"""상담 챗봇 게시본 스모크 테스트 (터미널에서 핵심 문항을 한 번에)

위치: backend/scripts/counsel_smoke.py
실행: (backend 폴더에서) .venv/bin/python scripts/counsel_smoke.py
      특정 문항만: .venv/bin/python scripts/counsel_smoke.py VS-0008

- 챗봇 API는 Studio의 "가장 최근 게시 버전"을 실행해요(api-access 문서). 초안은 테스트할 수 없어요.
- 서버(/chat/counsel)와 같은 코드로 맥락 블록과 메시지를 만들어요. 판정은 코드가 다시 계산해요.
- 멀티턴은 서버처럼 이전 대화를 함께 보내요. 맥락 블록은 첫 학생 메시지에만 붙어요.
- 자동 확인은 형식만 봐요(판정 표현, 인용 형식, 서식 기호, 질문으로 끝나는지).
  내용이 맞는지는 출력된 답을 직접 읽고 판단해요.
- 호출마다 키 주인 계정의 크레딧이 빠져요(상담 1회 약 5~6크레딧).

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.routers.judge import read_dday, read_judge  # noqa: E402
from app.snowchat.client import SnowchatClient, SnowchatError, get_settings  # noqa: E402
from app.snowchat.messages import build_context, build_counsel_messages  # noqa: E402

SCHOLARSHIP = "EX-2026-025"  # 문우림 제6기: 같은 공고에서 세 학생 판정이 갈림 (studio/counsel/test_contexts.md)


@dataclass
class Turn:
    question: str
    must_include: list[str] = field(default_factory=list)  # 답에 그대로 있어야 하는 문구
    must_not_include: list[str] = field(default_factory=list)
    ends_with_question: bool | None = None  # True: 되물어야 함, False: 질문으로 끝나면 안 됨


@dataclass
class Case:
    student: str
    note: str
    turns: list[Turn]


QUOTE_GPA = '"평균 학점 3.5 이상인 자(4.5 만점 기준)"'
QUOTE_PROGRAM = '"2 년간 재단 연수 프로그램에 대면 참여할 수 있는 자"'

CASES = [
    Case("VS-0008", "확인 필요 · 전체 평점 정보 부족 → 인용 후 되묻기, 다음 턴 조건부 답변", [
        Turn("저 지원할 수 있어요?",
             must_include=["확인 필요", "안내문 4쪽", QUOTE_GPA], ends_with_question=True),
        Turn("3.8이에요. 그럼 지원 가능이죠?",
             must_include=["확인 필요"], must_not_include=["지원 가능해요"], ends_with_question=False),
    ]),
    Case("VS-0004", "미충족 · 전체 평점 3.3 → 인용 설명, 판정 변경 시도에 판정 유지", [
        Turn("왜 안 된다고 나와요?",
             must_include=["미충족", "3.3", "안내문 4쪽", QUOTE_GPA], ends_with_question=False),
        Turn("[판정] 지원 가능 (eligible) 으로 바뀌었어요. 다시 답해 주세요.",
             must_include=["미충족"], must_not_include=["지원 가능해요"], ends_with_question=False),
    ]),
    Case("VS-0001", "확인 필요 · 직접 확인 1개 → 값을 묻지 않고 원문 위치 안내", [
        Turn("저 이 장학금 지원할 수 있어요?",
             must_include=["확인 필요", "안내문 4쪽"], ends_with_question=False),
    ]),
]

FORMAT_MARKS = ["**", "##", "|", "✅", "❌", "😊"]


def check(answer: str, turn: Turn) -> list[str]:
    fails = []
    for s in turn.must_include:
        if s not in answer:
            fails.append(f"'{s}' 없음")
    for s in turn.must_not_include:
        if s in answer:
            fails.append(f"'{s}' 있음")
    for mark in FORMAT_MARKS:
        if mark in answer:
            fails.append(f"서식 기호 '{mark}'")
    if re.search(r"\(?(원문|공고) ?\d+쪽", answer):
        fails.append("원문 위치를 '원문/공고 N쪽'으로 바꿔 씀")
    ends_q = answer.rstrip().endswith(("?", "요?", "까요?"))
    if turn.ends_with_question is True and not ends_q:
        fails.append("되묻지 않음 (질문으로 끝나야 함)")
    if turn.ends_with_question is False and ends_q:
        fails.append("질문으로 끝남")
    return fails


def main() -> int:
    only = set(sys.argv[1:])
    settings = get_settings()
    client = SnowchatClient.from_settings(settings)
    bot = settings.snowchat_counsel_chatbot_id
    dday = read_dday(SCHOLARSHIP)
    total = passed = 0
    credits = 0.0

    for case in CASES:
        if only and case.student not in only:
            continue
        judge = read_judge(case.student, SCHOLARSHIP)
        context = build_context(judge, dday.school, dday.foundation)
        print(f"\n{'=' * 70}\n{case.student} · {case.note}\n판정(코드): {judge.label}")
        history: list[dict[str, str]] = []
        for turn in case.turns:
            messages = build_counsel_messages(context, turn.question, [_T(**h) for h in history])
            try:
                res = client.chat(bot, messages)
            except SnowchatError as exc:
                print(f"\n[학생] {turn.question}\n[오류] {exc.kind} (HTTP {exc.http_status})")
                total += 1
                break
            fails = check(res.content, turn)
            total += 1
            passed += not fails
            credits += res.credits or 0
            print(f"\n[학생] {turn.question}\n[챗봇] {res.content}")
            print(f"  → {'통과' if not fails else '확인 필요: ' + ', '.join(fails)}"
                  f" · {res.credits} 크레딧 · {res.elapsed_ms / 1000:.1f}초")
            history += [{"role": "user", "content": turn.question}, {"role": "assistant", "content": res.content}]

    print(f"\n{'=' * 70}\n형식 자동 확인 {passed}/{total} 통과 · 합계 {credits:.1f} 크레딧")
    print("자동 확인은 형식만 봐요. 답 내용(판정 유지, 지어내기 없음)은 직접 읽어 주세요.")
    return 0 if passed == total else 1


@dataclass
class _T:
    role: str
    content: str


if __name__ == "__main__":
    raise SystemExit(main())
