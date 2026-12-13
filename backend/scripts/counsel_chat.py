"""상담 챗봇 대화형 테스트 (터미널에서 직접 질문하기)

위치: backend/scripts/counsel_chat.py
실행: (backend 폴더에서)
      .venv/bin/python scripts/counsel_chat.py                       # 테스트 챗봇 59993, VS-0007 × 명도회(EX-2026-023)
      .venv/bin/python scripts/counsel_chat.py --bot 58345            # 운영 챗봇과 비교
      .venv/bin/python scripts/counsel_chat.py --student VS-0008 --scholarship EX-2026-025
      .venv/bin/python scripts/counsel_chat.py --show-context         # 챗봇에 가는 맥락 블록도 출력

- 서버(/chat/counsel)와 같은 코드로 맥락 블록을 만들어요([공고 원문 주소]·[제출 서류] 포함). 판정은 코드가 다시 계산해요.
- 서버처럼 이전 대화를 함께 보내고, 맥락 블록은 보내는 목록의 첫 학생 메시지에만 붙여요.
- 입력 중 명령: /new 대화 새로 시작 · /context 맥락 블록 보기 · /quit 끝내기 (Ctrl+D도 끝)
- 대화 기록은 backend/scripts/out/counsel_chat_<챗봇>_<시각>.md 에 저장돼요(git에 올리지 않음).
- 호출마다 키 주인 계정의 크레딧이 빠져요(1회 약 6크레딧, 웹 검색을 쓰면 더).

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.routers.judge import read_dday, read_judge  # noqa: E402
from app.services.documents import load_issuers  # noqa: E402
from app.services.scholarships import get_scholarship  # noqa: E402
from app.snowchat.client import SnowchatClient, SnowchatError, get_settings  # noqa: E402
from app.snowchat.messages import build_context, build_counsel_messages  # noqa: E402

TEST_BOT = "59993"  # 테스트 챗봇(web): 분류 v3 → Agent A/B/C (studio/counsel/workflow.md)
OUT_DIR = Path(__file__).resolve().parent / "out"


@dataclass
class _T:
    role: str
    content: str


def make_context(student: str, scholarship: str) -> tuple[str, str]:
    sch = get_scholarship(scholarship)
    if sch is None:
        raise SystemExit(f"공고를 찾을 수 없어요: {scholarship}")
    judge = read_judge(student, scholarship)
    dday = read_dday(scholarship)
    return build_context(judge, dday.school, dday.foundation, sch, load_issuers().items), judge.label


def main() -> int:
    ap = argparse.ArgumentParser(description="상담 챗봇에 터미널에서 직접 질문해요.")
    ap.add_argument("--bot", default=TEST_BOT, help=f"챗봇 ID (기본 {TEST_BOT} 테스트 챗봇, 운영은 58345)")
    ap.add_argument("--student", default="VS-0007", help="가상 학생 ID (기본 VS-0007)")
    ap.add_argument("--scholarship", default="EX-2026-023", help="공고 ID (기본 EX-2026-023 명도회)")
    ap.add_argument("--show-context", action="store_true", help="시작할 때 맥락 블록 출력")
    args = ap.parse_args()

    client = SnowchatClient.from_settings(get_settings())
    context, label = make_context(args.student, args.scholarship)

    OUT_DIR.mkdir(exist_ok=True)
    log_path = OUT_DIR / f"counsel_chat_{args.bot}_{datetime.now():%Y%m%d_%H%M%S}.md"
    log = log_path.open("w", encoding="utf-8")
    log.write(f"# 챗봇 {args.bot} · {args.student} × {args.scholarship} · 판정(코드) {label}\n\n")

    print(f"챗봇 {args.bot} · {args.student} × {args.scholarship} · 판정(코드): {label}")
    print("질문을 입력하세요. /new 새 대화 · /context 맥락 보기 · /quit 끝내기")
    if args.show_context:
        print(f"\n{context}\n")

    history: list[dict[str, str]] = []
    total = 0.0
    while True:
        try:
            question = input("\n[학생] ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not question:
            continue
        if question == "/quit":
            break
        if question == "/context":
            print(f"\n{context}")
            continue
        if question == "/new":
            history = []
            context, label = make_context(args.student, args.scholarship)  # 확인 버튼 등으로 판정이 바뀌었을 수 있어 다시 계산
            log.write("\n---\n\n(새 대화)\n\n")
            print(f"새 대화를 시작해요. 판정(코드): {label}")
            continue

        messages = build_counsel_messages(context, question, [_T(**h) for h in history])
        try:
            res = client.chat(args.bot, messages)
        except SnowchatError as exc:
            print(f"[오류] {exc.kind} (HTTP {exc.http_status}) {exc}")
            log.write(f"**학생**: {question}\n\n**오류**: {exc.kind} (HTTP {exc.http_status})\n\n")
            continue
        total += res.credits or 0
        cut = "" if res.finish_reason in (None, "stop") else f" · 끊김({res.finish_reason})"
        print(f"\n[챗봇]\n{res.content}")
        print(f"\n  ({res.credits} 크레딧 · {res.elapsed_ms / 1000:.1f}초{cut} · 누적 {total:.1f})")
        log.write(f"**학생**: {question}\n\n**챗봇** ({res.credits} 크레딧 · {res.elapsed_ms / 1000:.1f}초{cut}):\n\n{res.content}\n\n")
        log.flush()
        history += [{"role": "user", "content": question}, {"role": "assistant", "content": res.content}]

    log.write(f"\n합계 {total:.1f} 크레딧\n")
    log.close()
    print(f"합계 {total:.1f} 크레딧 · 기록: {log_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
