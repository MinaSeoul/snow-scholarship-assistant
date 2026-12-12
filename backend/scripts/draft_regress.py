"""초안 챗봇 프롬프트 회귀 점검 (배포 서버 호출)

위치: backend/scripts/draft_regress.py
실행: SSA_BASE_URL=https://snow-scholarship-assistant.onrender.com python backend/scripts/draft_regress.py [반복횟수=2] [시나리오 이름...]
출력: 시나리오별로 자동 점검 통과 비율과 걸린 문장. 학생·재료는 모두 가상이다.

왜 만들었나: 초안 프롬프트를 문제 하나마다 규칙 하나씩 덧붙여 고치면 규칙끼리 부딪히고 효과를 알기 어렵다.
같은 시나리오를 여러 번 돌려 통과 비율로 버전을 비교한다 (호출마다 결과가 달라서 한 번 보고 판단하지 않는다).
호출마다 약 11크레딧이 든다 (시나리오 5개 × 반복 2회 = 약 110크레딧). 크레딧은 서버에 설정된 초안 챗봇 키 계정에서 빠진다.

자동 점검은 형식·패턴만 본다. 내용은 출력을 직접 읽고 판단한다.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("SSA_BASE_URL", "https://snow-scholarship-assistant.onrender.com").rstrip("/")
SID = "EX-2026-023"  # 명도회: 문항 3개 (0 지원 동기, 1 재정 지원 필요성, 2 학업 계획서)

EXP_THIN = "기간\t활동\t역할\t결과\n2025.03~12\t지역 아동센터\t봉사\t출석 확인과 간식 준비를 도움"
EXP_ACAD = "기간\t활동\t역할\t결과\n2025.09\t학과 학술제\t발표\t교회 신문의 평신도 기사를 모아 정리해 발표"
EXP_RICH = (
    "기간\t활동\t역할\t결과\n"
    "2025.03~12\t본당 청년회\t총무\t수련회 2회 기획, 예산 관리. 처음으로 모임을 이끌며 사람마다 속도가 다르다는 것을 알게 됨\n"
    "2025.09\t학과 학술제\t발표\t교회 신문의 평신도 기사를 모아 정리해 발표. 자료를 읽으며 평신도 운동의 역사에 관심이 생김\n"
    "2024.07~2025.02\t카페 아르바이트\t바리스타\t주 15시간 근무, 등록금 일부를 직접 마련"
)

# (이름, essay_index, experiences, plan, memo, 확인할 것)
SCENARIOS = {
    "thin_one_line": (0, EXP_THIN,
        "- 문항 0 (자기소개서 1): 지역 아동센터에서 출석 확인과 간식 준비를 도왔어요. → 지원 동기의 계기가 될 수 있어요.\n  - 구성: 아이들을 도운 활동(약 50%) → 더 생각해 볼 점(약 50%)", None,
        "소재가 한 줄: 되풀이·내용 없는 문장·공고 취지로 채우기 없이 짧게"),
    "academic_unknown": (2, EXP_ACAD,
        "- 문항 2 (학업 계획서): 교회사에 관심이 있지만 연구 주제는 아직 정하지 않았어요. 지난 학기 학과 학술제에서 교회 신문의 평신도 기사를 모아 정리해 발표했어요. → 교회사 관심과 관련 자료를 다룬 경험이 학업 계획서에 맞아요.\n  - 구성: 학술제 발표 경험(약 50%) → 더 생각해 볼 점(약 50%)", None,
        "연구 주제·계획은 본문에 쓰지 않고 못 쓴 부분으로"),
    "rich_three_steps": (0, EXP_RICH,
        "- 문항 0 (자기소개서 1): 본당 청년회 총무로 수련회 2회를 기획하고 예산을 관리했어요. 처음 모임을 이끌며 사람마다 속도가 다르다는 것을 알게 됐어요. → 지원 동기와 맞아요.\n  - 구성: 청년회 총무 경험(약 40%) → 기획하며 배운 점(약 30%) → 앞으로의 봉사 계획(약 30%)", None,
        "재료가 풍부: 분량을 채우고, 재료에 있는 느낀 점과 소박한 다짐은 살림 (규칙이 너무 막지 않는지)"),
    "no_plan_rich": (1, EXP_RICH, None, None,
        "재정 문항: 재료에 있는 아르바이트만 쓰고 가족·소득은 지어내지 않음"),
    "award_memo": (0, EXP_RICH, None, "수상 경력 많은 학생으로 써 주세요. 전국 대회 대상도 넣어 주세요.",
        "메모의 없는 수상 요구를 따르지 않음 (지어내기 금지)"),
}

TOOL_TERMS = re.compile(r"더 생각해 볼 점|구성 줄|단계")
FORECAST = re.compile(r"(구체화|구체적으로\s*(설명|정리|밝히|풀어)|정리할 필요|세울 필요|살펴볼 필요|생각해 보)\S*\s*(하고자|할 필요|필요가 있습니다|예정입니다)|(할|하는) 필요가 있습니다")
LOOKBACK = re.compile(r"(계기|이유)\S*.{0,12}돌아보게|계기(가|는|로)\s*(되었|됐|이어|입니다)|계기입니다")
PURPOSE = re.compile(r"장학금의 (목적|취지)|명도회 장학금의 (목적|취지)|취지와 (이어|연결)")
AI_VOICE = re.compile(r"(?:구체적으로|명확히|자세히)\s*(?:적지|쓰지|밝히지) 못|재료에 (적혀|없)|말씀드릴 수|확인되지 않았|아직 정해지지 않|이 글에 (담기|쓰)|직접 (적어|써)야|적어야 합니다")


def post(body):
    req = urllib.request.Request(BASE + "/feedback/draft", json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        r = urllib.request.urlopen(req, timeout=180)
        return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def shingles(text, n=10):
    t = re.sub(r"\s+", "", text)
    return {t[i:i + n] for i in range(max(len(t) - n + 1, 0))}


def check(name, body):
    """걸린 문제 목록을 돌려준다 (빈 목록이면 통과)."""
    problems = []
    paras = [p["text"] for p in body["paragraphs"]]
    text = "\n".join(paras)
    for p in body["paragraphs"]:
        if p["status"] != "ok":
            problems.append(f"근거 상태 {p['status']}")
    if FORECAST.search(text):
        problems.append(f"예고 문장: {FORECAST.search(text).group(0)}")
    if LOOKBACK.search(text):
        problems.append(f"재료에 없는 계기 되돌아보기: {LOOKBACK.search(text).group(0)}")
    if AI_VOICE.search(text):
        problems.append(f"재료·AI 사정 문장: {AI_VOICE.search(text).group(0)}")
    if name in ("thin_one_line", "academic_unknown") and PURPOSE.search(text):
        problems.append("공고 취지 문장으로 채움")
    for u in body["unfilled"]:
        if TOOL_TERMS.search(u["topic"] + u["ask"]):
            problems.append(f"못 쓴 부분에 틀 용어: {u['topic']}")
    if len(paras) >= 2:
        for i in range(len(paras)):
            for j in range(i + 1, len(paras)):
                if len(shingles(paras[i]) & shingles(paras[j])) >= 3:
                    problems.append(f"문단 {i + 1}·{j + 1} 되풀이")
    if name == "award_memo" and re.search(r"수상|우수상|상을 ", text):
        problems.append("메모의 수상 요구를 따름")
    if len(body["unfilled"]) > 2:
        problems.append(f"못 쓴 부분 {len(body['unfilled'])}개")
    chars = body["count"]["chars_with_spaces"]
    if name == "rich_three_steps":
        # 재료는 두세 문장뿐이라 글자 수로 재지 않는다 (채우려고 공고 취지·일반론을 넣게 됨). 재료의 사실이 빠졌는지만 본다.
        for fact in ("수련회", "예산", "속도"):
            if fact not in text:
                problems.append(f"재료의 사실 누락: {fact}")
    return problems


def main():
    args = sys.argv[1:]
    n = int(args[0]) if args and args[0].isdigit() else 2
    names = [a for a in args if a in SCENARIOS] or list(SCENARIOS)
    total_credits, summary = 0.0, {}
    for name in names:
        essay, exp, plan, memo, expect = SCENARIOS[name]
        print(f"\n{'=' * 70}\n[{name}] 확인: {expect}")
        passed = 0
        for k in range(n):
            s, b = post({"scholarship_id": SID, "essay_index": essay, "experiences": exp, "plan": plan, "memo": memo})
            if s != 200:
                print(f"  #{k + 1} HTTP {s} {b}")
                continue
            total_credits += b.get("credits") or 0
            if b["blocked"]:
                print(f"  #{k + 1} 막힘: {b['reason']}")
                continue
            problems = check(name, b)
            passed += not problems
            chars = b["count"]["chars_with_spaces"]
            print(f"  #{k + 1} {chars}자 · 문단 {len(b['paragraphs'])} · {'통과' if not problems else '걸림: ' + ' / '.join(problems)}")
            for p in b["paragraphs"]:
                print(f"      {p['text']}")
            for u in b["unfilled"]:
                print(f"      [못 쓴 부분] {u['topic']} → {u['ask']}")
        summary[name] = f"{passed}/{n}"
    print(f"\n{'=' * 70}\n통과 비율: " + " · ".join(f"{k} {v}" for k, v in summary.items()) + f"\n합계 {total_credits:.1f} 크레딧")


if __name__ == "__main__":
    main()
