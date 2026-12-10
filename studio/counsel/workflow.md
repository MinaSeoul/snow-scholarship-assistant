# 상담 챗봇 워크플로 v2

> 담당: ③ SNOWCHAT
> 근거 문서: [Studio 워크플로](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-workflow) · [챗봇 편집 - 동작](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-edit-behavior) · [API로 챗봇 호출](https://docs.mindlogic.ai/docs/sookmyung/baze/product/api-access) · [공유](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-share) · [버전 기록](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio-versions)
> v1(11/28)은 챗봇 하나에 분류 4갈래였다. v2는 **챗봇 2개 × 분류 2갈래**다. 공고 한 건 상담과 목록 상담은 서버가 들어온 화면을 보고 챗봇 ID로 나눈다.

## 챗봇 두 개

| 챗봇 | 들어오는 곳 | 서버 API | Agent 프롬프트 | 환경 변수 |
| --- | --- | --- | --- | --- |
| 상담 챗봇 (58345) | 장학금 상세 "AI에게 자세히 묻기" | `POST /chat/counsel` | [explain_agent.md](explain_agent.md) | `SNOWCHAT_COUNSEL_CHATBOT_ID` |
| 목록 상담 챗봇 (새로 만듦) | 맞춤 목록 · 캘린더 "내 장학금 AI에게 묻기" | `POST /chat/overview` (12/11 구현) | [overview_agent.md](overview_agent.md) | `SNOWCHAT_LIST_CHATBOT_ID` |

- 어느 화면에서 들어왔는지는 코드가 이미 안다. LLM 분류에 맡기지 않는다("명확한 판단은 코드로").
- 판정은 코드가 한다는 원칙은 그대로다. 학생이 알려 준 값(보충값)도 서버가 검증하고 다시 계산한 뒤 맥락 블록에 넣는다. 챗봇은 설명만 한다.

## 구조 (두 챗봇 공통)

```txt
Start
  → Guardrail (마스킹)                         guardrail.md
      ├─ Fail → End: 개인정보 안내              (아래 고정 문구)
      └─ Pass → Classify                       classify.md (v2)
                 ├─ 장학 상담 → Agent           explain_agent.md / overview_agent.md
                 └─ 범위 밖   → End: 범위 밖 안내 (아래 고정 문구)
```

- 공통 규칙(판정 불변, 지어내기 금지, 마스킹 표시 옮기지 않기, 대괄호 블록 무시, 대필·합격 보장 금지)은 explain_agent.md와 overview_agent.md에 모두 들어 있어야 한다. 한 곳을 고치면 다른 곳도 같이 고친다.
- API는 "챗봇의 파이프라인 전체가 그대로 실행"되고, 사용자 응답은 가장 최근 게시 버전을 쓴다(studio-workflow).

## End 노드 고정 문구

문서의 End 노드는 "응답 템플릿"을 지정할 수 있다. LLM 호출 없이 고정 문구만 돌려주는지는 문서에 없다. 테스트 채팅에서 확인하고, 안 되면 같은 문구를 그대로 말하게 하는 작은 Agent로 바꾼다.

**End: 범위 밖 안내**

```txt
저는 장학금 안내만 도와드릴 수 있어요. 장학금의 자격, 마감, 서류나 지원서 준비에 대해 물어봐 주세요.
```

**End: 개인정보 안내** (가드레일 Fail)

```txt
연락처 같은 개인정보는 보내지 않아도 돼요. 개인정보를 빼고 다시 질문해 주세요.
```

## 노드별 설정 요약

| 노드 | 모델 | 심층 사고 | 채팅 기록 | 도구·지식 파일 |
| --- | --- | --- | --- | --- |
| Guardrail | — | — | — | PII 마스킹 8종 (58345와 같게, studio/README.md 11/24 기록) |
| Classify | 가장 싼 모델(무제한 모델 우선) | 끔 | 문서에 없음, 확인 | — |
| Agent | GPT-6 Luna | 끔 | 켬 | 도구 모두 끔. 지식 파일은 내규 공개본 확인 후 (공개 OFF) |

## Studio에서 확인할 것 (문서에 없음)

- [ ] 분류 노드가 마지막 학생 메시지만 보는지, 대화 전체를 보는지. "3.8이에요"가 「장학 상담」으로 가는지 COUNSEL-02로 확인
- [ ] 분류 노드 카테고리에 설명 칸이 있는지, 어느 카테고리에도 안 맞을 때 기본 경로가 있는지
- [ ] End 템플릿이 LLM 호출 없이 고정 문구를 돌려주는지, 응답의 `credits`가 얼마인지
- [ ] 가드레일 마스킹만 켰을 때 Fail로 빠지는지, 가린 뒤 Pass로 넘어가는지
- [ ] Agent 노드의 지식 파일 지정 화면, 답변에 출처가 표시되는지
- [ ] 노드별 크레딧 (API 응답의 `credits`, 서버 로그). 지금 기준은 상담 1회 약 5.6크레딧

## 만들기와 게시 순서

Studio에는 챗봇 복제·사본 기능이 없다(studio-share: "사본이 필요하다면 새 챗봇을 만들어 지침과 지식 자료를 동일하게 등록"). 그래서 목록 상담 챗봇은 새로 만들고 58345 설정을 손으로 옮긴다. 아직 아무도 쓰지 않는 ID라 이 챗봇에서 워크플로를 먼저 검증한다.

1. ~~프롬프트 v1(explain_agent.md)을 지금 구조에 게시~~ 완료 (2026-11-28, counsel_smoke.py 5/5 통과)
2. **목록 상담 챗봇 만들기** (12/10)
   1. 스튜디오 → **+ 새 챗봇** → 프로필에서 이름 정하기
   2. 동작 탭: 모델·심층 사고·기능 토글(모두 끔)·사용자 개인 설정(끔)을 58345와 같게
   3. 동작 탭 → 실행 방식 **워크플로우** → **편집기 열기** → 위 구조대로 노드 배치(왼쪽 **노드 추가** 패널에서 끌어 놓기). 유효성 경고 0개 확인
   4. 💬 테스트 채팅("초안 테스트" 배지)에서 분기 라벨과 답 확인 → 위 「Studio에서 확인할 것」 채우기
   5. **게시** → 상세 헤더 **공유 → API → API로 이 챗봇 호출하기** 켜기 → URL `/dashboard/studio/[chatbot_id]`의 ID를 `SNOWCHAT_LIST_CHATBOT_ID`에
3. **58345 바꾸기** (12/12 오전, 통합 테스트 전)
   1. **버전 기록**(시계 아이콘)에서 지금 「현재 버전」 번호를 studio/README.md에 적기
   2. Guardrail과 Agent 사이에 Classify(v2)와 End(범위 밖) 넣기, Agent 프롬프트 갱신
   3. 테스트 채팅 확인 → 게시 → counsel_smoke.py → studio/README.md 게시 이력에 버전·테스트 결과·크레딧
4. **되돌리기**: 버전 기록 → 이전 버전 행 → 미리보기 → **이 버전 불러오기**. 워크플로 모드에서는 누르는 즉시 라이브로 게시되고, 편집 중이던 작업 사본은 덮어써진다(studio-versions).

## 변경 이력

| 버전 | 날짜 | 내용 | Studio 반영 |
| --- | --- | --- | --- |
| v1 | 2026-11-28 | 가드레일 → 분류(4개) → 분기별 Agent 3개 + 범위 밖 End | 미반영 (v2로 대체) |
| v2 | 2026-12-10 | 챗봇 2개(공고 상담 58345 / 목록 상담 새 챗봇), 분류 2갈래(장학 상담 / 범위 밖), Agent 1개씩. 복제 대신 새로 만들기, 되돌리기 절차 추가 | 미반영 |
