# 상담 챗봇 워크플로 v1

> 담당: ③ SNOWCHAT
> 근거 문서: [Studio 워크플로](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-workflow) · [챗봇 편집 - 동작](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-edit-behavior) · [API로 챗봇 호출](https://docs.mindlogic.ai/docs/sookmyung/baze/product/api-access)
> 지금 게시된 구조는 Start → Guardrail(마스킹) → Agent → End예요. v1은 분류 노드로 질문을 4갈래로 나눠서, 분기마다 역할이 좁은 Agent가 답하게 해요.

## 구조

```txt
Start
  → Guardrail (마스킹)                         guardrail.md
      ├─ Fail → End: 개인정보 안내              (아래 고정 문구)
      └─ Pass → Classify                       classify.md
                 ├─ 자격·판정 → Agent: 판정 설명   explain_agent.md
                 ├─ 지원서    → Agent: 지원서 안내 application_agent.md
                 ├─ 일반 장학 → Agent: 장학 일반   general_agent.md
                 └─ 범위 밖   → End: 범위 밖 안내  (아래 고정 문구)
```

- 판정은 코드가 한다는 원칙은 그대로예요. 모든 Agent가 서버가 만든 같은 맥락 블록을 받고, 응답의 `status`·`label`은 서버가 `JudgeResult`로 채워요(`backend/app/routers/chat.py`). 그래서 백엔드는 바꾸지 않아요.
- Agent 노드는 각자 프롬프트를 가져요. 판정 불변, 지어내기 금지, 마스킹 표시 옮기지 않기, 대괄호 블록 무시, 대필·합격 보장 금지는 세 프롬프트에 모두 들어 있어야 해요. 한 곳을 고치면 나머지도 같이 고쳐요.
- API는 "챗봇의 파이프라인 전체가 그대로 실행"되고 "일반 RAG 챗봇과 워크플로우 챗봇을 지원"해요(api-access). 응답은 가장 최근 게시 버전을 써요(studio-workflow).

## End 노드 고정 문구

문서의 End 노드는 "사용자에게 보낼 응답 템플릿"을 지정할 수 있어요. LLM 호출 없이 고정 문구만 돌려주는지는 문서에 없어요. 테스트 채팅에서 확인하고, 안 되면 같은 문구를 그대로 말하게 하는 작은 Agent로 바꿔요.

**End: 범위 밖 안내**

```txt
저는 장학금 안내만 도와드릴 수 있어요. 지금 보고 있는 장학금의 자격, 마감, 서류나 지원서 준비에 대해 물어봐 주세요.
```

**End: 개인정보 안내** (가드레일 Fail)

```txt
연락처 같은 개인정보는 보내지 않아도 돼요. 개인정보를 빼고 다시 질문해 주세요.
```

## 노드별 설정 요약

| 노드 | 모델 | 심층 사고 | 채팅 기록 | 도구·지식 파일 |
| --- | --- | --- | --- | --- |
| Guardrail | — | — | — | — |
| Classify | 가장 싼 모델(무제한 모델 우선) | 끔 | 문서에 없음, 확인 | — |
| 판정 설명 | GPT-6 Luna (지금과 같음) | 끔 | 켬 | 모두 끔 |
| 지원서 안내 | 판정 설명과 같게 시작, 측정 후 낮춤 | 끔 | 켬 | 모두 끔 |
| 장학 일반 | 판정 설명과 같음 | 끔 | 켬 | 모두 끔 (웹 검색 특히) |

## Studio에서 확인할 것 (문서에 없음)

- [ ] 분류 노드가 마지막 학생 메시지만 보는지, 대화 전체를 보는지. 마지막만 본다면 "3.8이에요" 같은 답이 「자격·판정」으로 가는지 COUNSEL-02로 꼭 확인
- [ ] 분류 노드 카테고리에 설명 칸이 있는지, 어느 카테고리에도 안 맞을 때 기본 경로가 있는지
- [ ] End 템플릿이 LLM 호출 없이 고정 문구를 돌려주는지, 응답의 `credits`가 얼마인지
- [ ] 가드레일 마스킹만 켰을 때 Fail로 빠지는지, 가린 뒤 Pass로 넘어가는지
- [ ] 노드별 크레딧 (API 응답의 `credits`, 서버 로그). 지금 기준은 상담 1회 약 5.6크레딧

## 게시 순서

1. ~~프롬프트 v1(explain_agent.md)을 지금 구조에 먼저 게시~~ 완료 (2026-11-28, counsel_smoke.py 5/5 통과)
2. 상담 챗봇(58345)을 **복제한 테스트용 챗봇**에서 위 구조를 만들어요. 58345는 저장하면 바로 재게시 팝업이 떠서, 만들다 만 워크플로가 SSA 웹에 그대로 나갈 수 있어요(studio/README.md 11/28 기록). 테스트용 챗봇도 공유 → API 스위치를 켜야 터미널에서 부를 수 있어요.
3. test_questions.csv 전체(기존 11 + 워크플로 문항)를 테스트용 챗봇에서 돌려요. 테스트 채팅에서는 분류·분기 결정 라벨이 기대 분기와 같은지 보고, 터미널에서는 `SNOWCHAT_COUNSEL_CHATBOT_ID`를 테스트용 챗봇 ID로 바꿔 counsel_smoke.py를 돌려요.
4. 모두 통과하면 58345에 같은 구조를 옮겨 게시하고, counsel_smoke.py로 한 번 더 확인한 뒤 studio/README.md 게시 이력에 버전·테스트 결과·크레딧을 적어요.

## 변경 이력

| 버전 | 날짜 | 내용 | Studio 반영 |
| --- | --- | --- | --- |
| v1 | 2026-11-28 | 가드레일 → 분류(4개) → 분기별 Agent 3개 + 범위 밖 End | 미반영 |
