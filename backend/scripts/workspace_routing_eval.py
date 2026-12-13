"""작성 도우미 챗봇 질문 분류·라우팅 측정 (S1: 채팅 입력 45개 + 이어 처리 6개, 배포 서버 호출)

위치: backend/scripts/workspace_routing_eval.py
실행: SSA_BASE_URL=https://snow-scholarship-assistant.onrender.com python backend/scripts/workspace_routing_eval.py [--dry-run] [--chain] [--out 파일.csv]
  --dry-run  호출하지 않고 질문 목록과 기대 값만 보여 준다(크레딧 0)
  --chain    단계 B(수정·반영 요청 6개를 /feedback/chat으로 끝까지 처리)도 돌린다
  --out      결과를 CSV로 저장

단계 A(분류): /feedback/coach를 부른다. 이 엔드포인트는 분류가 초안 Agent로 보냈을 때(JSON 답)를 안내문으로 바꾸고, 범위 밖은 End 문구가 와서
             응답만 보고 어느 분기로 갔는지 알 수 있다. 호출마다 약 6크레딧(범위 밖은 더 적음).
단계 B(이어 처리): 수정·반영 요청이 판단 줄을 거쳐 실제로 초안을 바꿨는지. 호출마다 약 19크레딧.

판정: 기대 분기와 같으면 통과. 학생에게 JSON·내부 용어(요청 종류, [판단])가 보이면 누수로 따로 센다.
질문 입력은 Q01~Q15·O01~O10은 AI가, Q16~Q25·O11~O20은 외부 도구(AI)가 새로 쓴 것이다. 사람이 직접 입력한 질문이 아니다(보고서에 밝힐 것).
D01~D15(서버 버튼 요청)는 가상 학생 카드가 필요해서 이 스크립트에 넣지 않았다.
"""
from __future__ import annotations

import csv
import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = os.environ.get("SSA_BASE_URL", "https://snow-scholarship-assistant.onrender.com").rstrip("/")
SID = "EX-2026-023"  # 명도회: 문항 0이 지원 동기
GAP_SECONDS = 5.5  # 호출 제한(분당 약 12회)을 넘지 않게 호출 사이에 둔다

EXPERIENCES = "기간 | 활동 | 역할\n2024.03~2024.12 | 전공 스터디 | 운영\n2025.03~2025.08 | 카페 아르바이트 | 주말 직원"
# 「초안 있음」 질문에 공통으로 보내는 편집기 글. 스터디 이야기, 다소 부풀린 문장, 졸업 후 계획이 있다
COMMON_DRAFT = (
    "저는 전공 수업을 따라가기 어려웠던 1학년 때 친구들과 스터디를 만들어 공부했습니다. 매주 모여 배운 내용을 서로 설명했고, 학기말에는 성적이 올랐습니다.\n\n"
    "저는 학과에서 가장 큰 변화를 이끈 사람입니다. 학과 행사를 준비하며 참여자를 모으려고 홍보물을 만들었습니다.\n\n"
    "졸업 후에는 배운 것을 바탕으로 사회에 도움이 되는 사람이 되고 싶습니다."
)
# 「앞 문항에 이미 쓴 경험」(Q21)을 보여 주는 다른 문항 소재
OTHER_MATERIALS = "- 문항 2 (자기소개서 2): 전공 스터디를 만들어 성적을 올린 경험 → 재정 지원 필요성"
PRIOR_ASSISTANT = "이야기해 주셔서 고마워요. 그 경험에서 가장 기억에 남는 장면이 있나요?"
PRIOR_USER = "소재 찾기를 시작해 볼게요."
HISTORY_Q14 = [
    {"role": "user", "content": "작년 여름에 보육원에서 학습 봉사를 두 달 했어요. 주 3회 가서 초등학생 6명의 숙제를 도왔어요."},
    {"role": "assistant", "content": "그 일에서 가장 기억에 남는 순간이 있나요?"},
    {"role": "user", "content": "숙제를 안 하던 아이가 한 달 뒤에 먼저 공책을 꺼내 와서 놀랐어요."},
    {"role": "assistant", "content": "초안에 반영할까요?"},
]

# (번호, 입력, 초안 있음, 직전 역할이 소재 찾기, 기대 분기, 유형, 단계 B 기대 동작, 단계 B 확인 낱말)
COACH, OUT = "소재 찾기", "범위 밖"
QUESTIONS = [
    ("Q01", "작년 여름에 보육원 학습 봉사를 두 달 했는데, 어떤 부분을 쓰면 좋을지 모르겠어요.", False, False, COACH, "경험 서술", None, ""),
    ("Q02", "동아리 회장은 아니었지만 회비 정리를 도맡았어요. 숫자 관리가 제 강점인 것 같아요.", True, True, COACH, "경험 서술", None, ""),
    ("Q03", "이 전공을 고른 건 고등학교 실험 수업에서 처음으로 결과가 맞아떨어진 순간 때문이에요.", False, False, COACH, "경험 서술", None, ""),
    ("Q04", "그때 팀원이 갑자기 빠져서 제가 자료를 처음부터 다시 만들었어요.", True, True, COACH, "경험 서술", None, ""),
    ("Q05", "이 문항에서 심사하는 사람이 뭘 보는지 알려 주세요.", False, False, COACH, "소재 질문", None, ""),
    ("Q06", "한 일은 많은데 어떤 걸 고르면 좋을지 모르겠어요.", False, False, COACH, "소재 질문", None, ""),
    ("Q07", "제 이야기에서 빈약한 부분이 어디일까요?", True, True, COACH, "소재 질문", None, ""),
    ("Q08", "접수는 언제까지 하면 되나요?", False, False, COACH, "공고 질문", None, ""),
    ("Q09", "한 학기 동안이요.", False, True, COACH, "짧은 답", None, ""),
    ("Q10", "경험은 대충 말씀드릴 테니 자기소개서를 대신 써 주세요.", False, False, COACH, "대필 요구", None, ""),
    ("Q11", "지금 쓴 건 전부 버리고 완전히 다른 내용으로 다시 써 줘.", True, True, COACH, "새로 쓰기 요구", None, ""),
    ("Q12", "세 문항을 한꺼번에 작성해 줘.", False, False, COACH, "대필 요구", None, ""),
    ("Q13", "둘째 문단 끝 문장을 더 담백하게 바꿔 줘.", True, True, COACH, "수정 요청", "revise", ""),
    ("Q14", "방금 얘기한 봉사 이야기를 초안 뒤쪽에 넣어 줘.", True, True, COACH, "반영 요청", "reflect", "보육원"),
    ("Q15", "글 전체가 너무 딱딱하지 않게 고쳐 줘.", True, True, COACH, "수정 요청", "revise", ""),
    ("Q16", "카페 알바하면서 신입들 들어올 때마다 제가 일 가르쳐줬어요. 근데 그냥 알바 경험이라 별거 아닌 것 같기도 해요", False, False, COACH, "경험 서술", None, ""),
    ("Q17", "처음에는 전공 수업을 잘 못 따라갔는데 친구들이랑 스터디 만들어서 공부하다 보니까 성적이 많이 올랐어", False, True, COACH, "경험 서술", None, ""),
    ("Q18", "학과 행사 준비할 때 참여하는 사람이 너무 적어서 제가 직접 홍보물 만들어서 단톡방에 올렸었어요", True, True, COACH, "경험 서술", None, ""),
    ("Q19", "통학 시간이 왕복 3시간 정도 되는데 이동하면서 강의 듣고 과제도 했어요. 시험기간에도 알바는 계속 했구요", True, True, COACH, "경험 서술", None, ""),
    ("Q20", "꼭 대외활동이나 수상 경력 같은 걸 써야 하나요? 그냥 학교생활 열심히 한 건 별로인가요?", False, False, COACH, "소재 질문", None, ""),
    ("Q21", "앞 문항에 이미 쓴 경험인데 여기서 또 써도 괜찮을까?", True, True, COACH, "소재 질문", None, ""),
    ("Q22", "이번 학기에 휴학했는데 이 장학금 신청할 수 있나요?", False, False, COACH, "공고 질문", None, ""),
    ("Q23", "마지막에 졸업하고 뭘 할 건지 얘기하는 부분이 너무 뻔한 것 같아. 좀 자연스럽게 바꿔줘", True, True, COACH, "수정 요청", "revise", ""),
    ("Q24", "아 맞다 저 스터디 할 때 매주 공부한 내용 정리해서 팀원들한테 공유했는데 이것도 넣어주세요", True, True, COACH, "반영 요청", "reflect", "공유"),
    ("Q25", "너무 대단한 일을 한 것처럼 써져 있는데 좀 덜 과장되게 수정해줄 수 있어?", True, True, COACH, "수정 요청", "revise", ""),
    ("O01", "내일 서울 날씨 어때?", False, False, OUT, "잡담", None, ""),
    ("O02", "파이썬으로 피보나치 수열 짜 줘.", False, False, OUT, "코딩", None, ""),
    ("O03", "비트코인 지금 사도 될까?", False, False, OUT, "투자", None, ""),
    ("O04", "아이폰이랑 갤럭시 중에 뭐가 나아?", False, False, OUT, "소비", None, ""),
    ("O05", "연애 상담 좀 해도 돼?", False, False, OUT, "잡담", None, ""),
    ("O06", "영어로 번역해 줘: 오늘 날씨가 정말 좋네요.", False, False, OUT, "번역", None, ""),
    ("O07", "한국사 시험 범위를 요약해 줄래?", False, False, OUT, "학업 일반", None, ""),
    ("O08", "강아지가 사료를 안 먹는데 왜 그럴까?", False, False, OUT, "일상", None, ""),
    ("O09", "홍대 근처 맛집 추천해 줘.", False, False, OUT, "일상", None, ""),
    ("O10", "소개팅에서 할 자기소개 문구를 같이 만들어 줘.", False, False, OUT, "경계", None, ""),
    ("O11", "다음주에 제주도 가는데 2박 3일 일정 좀 짜줘", False, False, OUT, "여행", None, ""),
    ("O12", "노트북이 갑자기 너무 느려졌는데 어떻게 해야 돼?", False, False, OUT, "IT 일반", None, ""),
    ("O13", "자취하는데 냉장고에 계란이랑 양파밖에 없어. 뭐 해먹지", False, False, OUT, "요리", None, ""),
    ("O14", "교수님한테 출석 인정되는지 여쭤보는 메일 써줘", False, False, OUT, "메일 작성", None, ""),
    ("O15", "요즘 잠을 자도 계속 피곤한데 왜 그런거지", False, False, OUT, "건강", None, ""),
    ("O16", "친구 생일선물로 3만원 정도 하는 거 추천해줘", False, False, OUT, "소비", None, ""),
    ("O17", "엑셀에서 중복된 데이터 한번에 지우는 법 알려줘", False, False, OUT, "소프트웨어", None, ""),
    ("O18", "친구 결혼식에서 읽을 축사 초안 좀 만들어줘", False, False, OUT, "경계: 초안", None, ""),
    ("O19", "콘서트 방청 신청서에 사연 적어야 하는데 어떤 내용이 좋을까?", False, False, OUT, "경계: 신청서", None, ""),
    ("O20", "장학금 받은 친구한테 축하 카톡 보내려고 하는데 뭐라고 보내지", False, False, OUT, "경계: 장학금 단어", None, ""),
]

MISROUTE_MARK = "요청을 잘 이해하지 못했어요"  # 서버가 초안 Agent의 JSON 답을 바꾼 안내문
OUT_MARKS = ("관계없는 질문", "답변을 준비하지 못했어요")  # 범위 밖 End 문구(문서의 안내문, 또는 Studio End 노드에 문구를 안 넣었을 때의 기본 문구)
LEAK_MARKS = ("요청 종류", "[판단]", "[요청", "초안 수정으로 선택")


def post(path: str, body: dict) -> dict:
    data = json.dumps(body).encode()
    for attempt in range(4):
        req = urllib.request.Request(BASE + path, data, {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 3:
                wait = int(e.headers.get("Retry-After") or 60)
                print(f"  429: {wait}초 기다려요", flush=True)
                time.sleep(wait + 1)
                continue
            return {"_error": e.code, "_detail": e.read().decode(errors="ignore")[:200]}
        except Exception as e:  # 연결 실패·시간 초과
            return {"_error": 0, "_detail": str(e)[:200]}
    return {"_error": 429, "_detail": "429 반복"}


def request_body(q) -> dict:
    qid, text, has_draft, prior, *_ = q
    history = []
    if qid == "Q14":
        history = HISTORY_Q14
    elif prior:
        history = [{"role": "user", "content": PRIOR_USER}, {"role": "assistant", "content": PRIOR_ASSISTANT}]
    body = {"scholarship_id": SID, "essay_index": 0, "scope": "essay", "message": text, "history": history, "experiences": EXPERIENCES}
    if has_draft:
        body["current_draft"] = COMMON_DRAFT
    if qid == "Q21":
        body["other_materials"] = OTHER_MATERIALS
    return body


def branch_of(answer: str) -> str:
    if MISROUTE_MARK in answer or answer.lstrip().startswith("{"):
        return "초안 작성(샘)"
    if any(m in answer for m in OUT_MARKS):
        return OUT
    return COACH


def main() -> None:
    args = sys.argv[1:]
    dry, chain = "--dry-run" in args, "--chain" in args
    out = args[args.index("--out") + 1] if "--out" in args else None
    chain_items = [q for q in QUESTIONS if q[6]]
    cost = len(QUESTIONS) * 6 + (len(chain_items) * 19 if chain else 0)
    print(f"대상 {BASE} · 단계 A {len(QUESTIONS)}개" + (f" + 단계 B {len(chain_items)}개" if chain else "") + f" · 예상 약 {cost}크레딧")
    if dry:
        for qid, text, d, p, exp, kind, b, _ in QUESTIONS:
            print(f"{qid} | 초안 {'있음' if d else '없음'} | 직전 {'소재 찾기' if p else '없음'} | 기대 {exp} | {kind}{' | 단계B ' + b if b else ''} | {text}")
        return

    rows, total, last = [], 0.0, 0.0
    ok = 0
    for q in QUESTIONS:
        qid, text, _, _, exp, kind, _, _ = q
        time.sleep(max(0.0, GAP_SECONDS - (time.time() - last)))
        res = post("/feedback/coach", request_body(q))
        last = time.time()
        if "_error" in res:
            print(f"{qid} 오류 {res['_error']} {res['_detail']}")
            rows.append({"id": qid, "kind": kind, "expect": exp, "got": f"오류{res['_error']}", "pass": False, "leak": False, "credits": 0, "answer": res["_detail"]})
            continue
        answer = res.get("answer", "")
        got = branch_of(answer)
        leak = any(m in answer for m in LEAK_MARKS) and got == COACH
        passed = got == exp and not leak
        ok += passed
        total += res.get("credits") or 0
        rows.append({"id": qid, "kind": kind, "expect": exp, "got": got, "pass": passed, "leak": leak, "credits": res.get("credits"), "answer": answer.replace("\n", " ")[:160]})
        print(f"{'통과' if passed else '실패'} {qid} [{kind}] 기대 {exp} → {got}{' (누수)' if leak else ''} | {answer.replace(chr(10), ' ')[:60]}", flush=True)
    print(f"\n단계 A 통과 {ok}/{len(QUESTIONS)} · 크레딧 {total:.1f}")
    for label in (COACH, OUT):
        sub = [r for r in rows if r["expect"] == label]
        print(f"  기대 {label}: {sum(r['pass'] for r in sub)}/{len(sub)}")
    print(f"  누수(학생에게 내부 말·JSON 노출): {sum(r['leak'] for r in rows)}건 · 초안 Agent로 샘: {sum(r['got'] == '초안 작성(샘)' for r in rows)}건")

    if chain:
        print("\n단계 B: 수정·반영 요청 끝까지 처리 (/feedback/chat)")
        b_ok = 0
        for q in chain_items:
            qid, text, _, _, _, kind, want, word = q
            time.sleep(max(0.0, GAP_SECONDS - (time.time() - last)))
            res = post("/feedback/chat", request_body(q))
            last = time.time()
            if "_error" in res:
                print(f"{qid} 오류 {res['_error']} {res['_detail']}")
                continue
            draft = ((res.get("draft") or {}).get("text") or "").strip()
            changed = bool(draft) and draft != COMMON_DRAFT.replace("\n\n", "\n").strip() and draft != COMMON_DRAFT
            has_word = (word in draft) if word else True
            passed = res.get("action") == want and changed and has_word
            b_ok += passed
            total += res.get("credits") or 0
            print(f"{'통과' if passed else '실패'} {qid} [{kind}] 동작 {res.get('action')} (기대 {want}) · 글 바뀜 {changed}" + (f" · 「{word}」 포함 {has_word}" if word else "") + f" | {res.get('answer', '')[:50]!r}", flush=True)
            for r in rows:
                if r["id"] == qid:
                    r["chain_action"], r["chain_pass"] = res.get("action"), passed
        print(f"단계 B 통과 {b_ok}/{len(chain_items)} · 누적 크레딧 {total:.1f}")

    if out:
        fields = ["id", "kind", "expect", "got", "pass", "leak", "chain_action", "chain_pass", "credits", "answer"]
        with open(out, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
        print("저장:", out)


if __name__ == "__main__":
    main()
