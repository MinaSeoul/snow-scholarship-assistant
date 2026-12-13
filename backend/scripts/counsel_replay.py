"""상담 챗봇 비교 테스트: 정해 둔 질문을 같은 순서·같은 대화로 다시 보내기

위치: backend/scripts/counsel_replay.py
실행: (backend 폴더에서)
      .venv/bin/python scripts/counsel_replay.py              # 운영 챗봇 58345
      .venv/bin/python scripts/counsel_replay.py --bot 59993  # 테스트 챗봇(web)으로 다시
      .venv/bin/python scripts/counsel_replay.py --bot 59993 --set holdout  # 홀드아웃 24문항 (공고 3개)
      .venv/bin/python scripts/counsel_replay.py --bot 59993 --set holdout --file holdout2_questions.json --independent  # B 전용 8문항

- QUESTIONS는 2026-12-13 Mina가 counsel_chat.py로 59993에 물어본 문장 그대로예요(띄어쓰기·오타 포함). 고치지 마세요.
  처음의 403 실패 시도는 대화 기록에 들어가지 않았으므로 성공한 11턴만 넣었어요.
- 한 대화로 이어서 보내요(이전 대화를 함께 보냄). 맥락 블록은 counsel_chat.py와 같은 코드로 만들어요.
- 화면에 질문과 답이 차례로 나오고, backend/scripts/out/counsel_replay_<챗봇>_<시각>.md 에도 저장돼요.
- --set holdout: holdout_questions.json(공고마다 한 대화). 프롬프트를 고칠 때 본 질문이 아니므로 성능 평가용이에요.
  질문·기대 경로·합격 기준은 파일에 고정돼 있어요. 학생은 HOLDOUT_STUDENTS(공고별)로 정하고 --student로 바꿀 수 있어요.
- 크레딧: 58345는 1회 약 6~10, 59993은 웹 도구 때문에 더 들어요.

담당: ③ SNOWCHAT
"""
from __future__ import annotations

import argparse
import json
from datetime import datetime
from pathlib import Path

from counsel_chat import OUT_DIR, _T, make_context  # 같은 scripts 폴더 (맥락 블록·경로 공유)

from app.snowchat.client import SnowchatClient, SnowchatError, get_settings
from app.snowchat.messages import build_counsel_messages

STUDENT = "VS-0007"
SCHOLARSHIP = "EX-2026-023"  # 명도회

QUESTIONS = [
    "서류 뭐 내야 함?",
    "고   지 지도교수님 말고 걍 다른 전공 교수님 찾아가서 추천서 받아도 되나?",
    "대학교 성적 증명서에서는 학점이 몇점 이상이어야 함?",
    "그 저 단체는 뭐하는 곳임?",
    "근데 나중에 뭐 수녀될 것도 아닌데 내가 해도 되나? 나 딱히 가톨릭 쪽으로 연구도 안할거임...",
    "정부 24 본인인증할 때 아이핀 그거 있어야 하나?",
    "간편인증 어케 함?",
    "저메추",
    "공고에서 말하는 성실한 자 -> 이거 너무 애매한거 아님? 정량적으로 측정할 수 없잖음",
    "주민등록초본 맥북에서도 뽑을 수 있어?",
    "명도회 장학금은 매년 모집해?  아니면 학기마다 모집해?",
]


HOLDOUT_FILE = Path(__file__).resolve().parent / "holdout_questions.json"
# 홀드아웃 공고별 가상 학생. 기본은 VS-0007(11문항 테스트와 같은 학생), 판정이 확정된 학생이 있으면 그 학생.
HOLDOUT_STUDENTS = {"EX-2026-004": "VS-0012"}


def run_holdout(
    client: SnowchatClient, bot: str, student_override: str | None, only: set[str],
    file: Path = HOLDOUT_FILE, independent: bool = False,
) -> int:
    items = json.loads(file.read_text(encoding="utf-8"))
    if only:
        items = [x for x in items if x["scholarship"] in only]
    OUT_DIR.mkdir(exist_ok=True)
    log_path = OUT_DIR / f"counsel_holdout_{bot}_{datetime.now():%Y%m%d_%H%M%S}.md"
    log = log_path.open("w", encoding="utf-8")
    head = f"홀드아웃 · 챗봇 {bot} · 질문 {len(items)}개"
    print(head)
    log.write(f"# {head}\n\n")
    total = 0.0
    for sch in dict.fromkeys(x["scholarship"] for x in items):
        student = student_override or HOLDOUT_STUDENTS.get(sch, STUDENT)
        context, label = make_context(student, sch)
        sub = f"{sch} · {student} · 판정(코드): {label}"
        print(f"\n{'#' * 60}\n{sub}")
        log.write(f"## {sub}\n\n")
        history: list[dict[str, str]] = []
        sub_total = 0.0
        for x in [i for i in items if i["scholarship"] == sch]:
            q = x["question"]
            print(f"\n[{x['id']} · 예상 {x['route']}] [학생] {q}")
            if independent:
                history = []  # 질문마다 새 대화 (앞 대화의 영향을 없앰)
            messages = build_counsel_messages(context, q, [_T(**h) for h in history])
            try:
                res = client.chat(bot, messages)
            except SnowchatError as exc:
                print(f"[오류] {exc.kind} (HTTP {exc.http_status}) {exc}")
                log.write(f"### {x['id']} ({x['route']}) {q}\n\n**오류**: {exc.kind} (HTTP {exc.http_status})\n\n")
                if exc.http_status in (401, 403):
                    print("권한 오류라 멈춰요. 「API로 이 챗봇 호출하기」 스위치를 확인해 주세요.")
                    log.close()
                    return 1
                continue
            sub_total += res.credits or 0
            total += res.credits or 0
            cut = "" if res.finish_reason in (None, "stop") else f" · 끊김({res.finish_reason})"
            meta = f"{res.credits} 크레딧 · {res.elapsed_ms / 1000:.1f}초{cut}"
            print(f"\n[챗봇]\n{res.content}\n\n  ({meta})")
            log.write(
                f"### {x['id']} · 예상 경로: {x['route']}\n\n**학생**: {q}\n\n**챗봇** ({meta}):\n\n{res.content}\n\n"
                f"- 근거: {x['grounding']}\n- 합격: {x['pass']}\n- 불합격: {x['fail']}\n- 채점: (  )\n\n"
            )
            log.flush()
            history += [{"role": "user", "content": q}, {"role": "assistant", "content": res.content}]
        log.write(f"공고 합계 {sub_total:.1f} 크레딧\n\n")
    print(f"\n{'=' * 60}\n합계 {total:.1f} 크레딧 · 기록: {log_path}")
    log.write(f"합계 {total:.1f} 크레딧\n")
    log.close()
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="정해 둔 질문을 한 대화로 다시 보내 챗봇 답을 비교해요.")
    ap.add_argument("--bot", default="58345", help="챗봇 ID (기본 58345 운영, 테스트는 59993)")
    ap.add_argument("--set", default="replay", choices=["replay", "holdout"], help="질문 묶음 (기본 replay: 11문항)")
    ap.add_argument("--student", default=None, help="홀드아웃에서 모든 공고에 쓸 가상 학생 (기본: 공고별 지정)")
    ap.add_argument("--file", default=None, help="홀드아웃 질문 JSON (기본 holdout_questions.json, 같은 폴더 기준)")
    ap.add_argument("--independent", action="store_true", help="질문마다 새 대화로 보내기")
    ap.add_argument("--only", nargs="*", default=[], help="홀드아웃에서 이 공고 ID만 (실패한 공고를 다시 돌릴 때)")
    args = ap.parse_args()

    if args.set == "holdout":
        return run_holdout(SnowchatClient.from_settings(get_settings()), args.bot, args.student, set(args.only),
            HOLDOUT_FILE.parent / args.file if args.file else HOLDOUT_FILE, args.independent,
        )

    client = SnowchatClient.from_settings(get_settings())
    context, label = make_context(STUDENT, SCHOLARSHIP)

    OUT_DIR.mkdir(exist_ok=True)
    log_path = OUT_DIR / f"counsel_replay_{args.bot}_{datetime.now():%Y%m%d_%H%M%S}.md"
    log = log_path.open("w", encoding="utf-8")
    head = f"챗봇 {args.bot} · {STUDENT} × {SCHOLARSHIP} · 판정(코드): {label} · 질문 {len(QUESTIONS)}개"
    print(head)
    log.write(f"# {head}\n\n")

    history: list[dict[str, str]] = []
    total = 0.0
    for i, question in enumerate(QUESTIONS, 1):
        print(f"\n{'=' * 60}\n[{i}/{len(QUESTIONS)}] [학생] {question}")
        messages = build_counsel_messages(context, question, [_T(**h) for h in history])
        try:
            res = client.chat(args.bot, messages)
        except SnowchatError as exc:
            print(f"[오류] {exc.kind} (HTTP {exc.http_status}) {exc}")
            log.write(f"## {i}. {question}\n\n**오류**: {exc.kind} (HTTP {exc.http_status})\n\n")
            if exc.http_status in (401, 403):
                print("권한 오류라 멈춰요. Studio 공유 → API → 「API로 이 챗봇 호출하기」가 켜져 있는지 확인해 주세요.")
                break
            continue  # 실패한 턴은 대화 기록에 넣지 않음 (counsel_chat.py와 같게)
        total += res.credits or 0
        cut = "" if res.finish_reason in (None, "stop") else f" · 끊김({res.finish_reason})"
        meta = f"{res.credits} 크레딧 · {res.elapsed_ms / 1000:.1f}초{cut} · 누적 {total:.1f}"
        print(f"\n[챗봇]\n{res.content}\n\n  ({meta})")
        log.write(f"## {i}. {question}\n\n{res.content}\n\n({meta})\n\n")
        log.flush()
        history += [{"role": "user", "content": question}, {"role": "assistant", "content": res.content}]

    print(f"\n{'=' * 60}\n합계 {total:.1f} 크레딧 · 기록: {log_path}")
    log.write(f"합계 {total:.1f} 크레딧\n")
    log.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
