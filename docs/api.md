# API 명세 요약

> 담당: ① 백엔드·판정

서버를 실행한 뒤 `/docs`에서 자동 생성 문서를 볼 수 있어요. 이 파일에는 요청·응답 예시를 정리해요.

## /list

`GET /list?student_id=VS-0001[&status=eligible]` → `ListResponse` (`backend/app/judge_models.py`)

학생 1명을 등록된 모든 장학금에 판정해서 돌려줘요 (AI 호출 없음).

- **정렬**: 지원 가능 → 확인 필요 → 미충족. 확인 필요 안에서는 자동 판정 조건을 모두 충족한 공고(`summary.auto_cleared`)가 먼저, 그다음 확인할 항목(`summary.to_check`)이 적은 순. 그다음 남은 마감 중 가장 빠른 날 순. 마감이 지난 공고, 마감일 없는 공고는 상태 안에서 맨 뒤.
- **`status` 필터**: `eligible` / `needs_check` / `ineligible`. `counts`는 필터와 상관없이 전체 기준이에요.
- **`dday`**: 카드 배지용 대표 라벨 (`D-3`, `D-DAY`, `마감`, 마감 정보 없으면 `null`). 교내·재단 중 아직 안 지난 마감 가운데 가장 빠른 것 기준이에요.
- **`dday_school` / `dday_foundation`**: 교내·재단 마감을 따로 계산한 값. 없으면 `null`.
- **`closed`**: 가진 마감이 모두 지났을 때만 `true`.
- **`warnings`**: 읽지 못해 건너뛴 공고 목록. 공고 형식(`models.Scholarship`)과 다르거나 검수 전(`draft`)이면 여기에 이유가 나와요. 비어 있어야 정상이에요.

예시: `GET /list?student_id=VS-0001` (2026-11-24 기준, 첫 항목만)

```json
{
  "student_id": "VS-0001",
  "counts": { "eligible": 0, "needs_check": 27, "ineligible": 4 },
  "items": [
    {
      "scholarship_id": "EX-2026-025", "name": "문우림 제6기 장학생 선발", "source": "external",
      "category": "활동", "amount": "연 800만원 + 교육비·답사비 전액(수도권 외 거주자 교통비)", "quota": "10명 내외", "rolling": false,
      "deadline_school": null, "deadline_foundation": "2026-12-11T23:59:00+09:00",
      "dday_school": null,
      "dday_foundation": { "deadline": "2026-12-11T23:59:00+09:00", "days_left": 17, "closed": false, "label": "D-17" },
      "dday": "D-17", "closed": false,
      "status": "needs_check", "label": "확인 필요",
      "summary": { "met": 6, "unmet": 0, "missing": 0, "manual": 1, "waived": 0, "total": 7, "to_check": 1, "auto_cleared": true },
      "missing_fields": [],
      "check_items": ["2년간 재단 연수 프로그램 대면 참여 가능자"]
    }
  ]
}
```

## /judge

`GET /judge?student_id=VS-0001&scholarship_id=IN-2026-004` → `JudgeResult` (`backend/app/models.py`)

**판정 상태 3종** (AI 없이 코드로 결정, 항상 같은 결과)

| `status` | `label` | 규칙 |
| --- | --- | --- |
| `eligible` | 지원 가능 | 필수·제외 조건이 모두 `met` (확인된 조건 기준) |
| `needs_check` | 확인 필요 | `unmet` 없음 + `missing` 또는 `manual` 1개 이상 |
| `ineligible` | 미충족 | `unmet` 1개 이상 (정보 부족이 있어도 미충족 우선) |

우대 조건(`type: preferred`)과 판정 제외 조건(`waived: true`)은 `status`에 영향을 주지 않고 표시만 해요.

**조건별 `reasons[].result`**

| 값 | 의미 | 화면 안내 |
| --- | --- | --- |
| `met` | 충족 (제외 조건이면 해당하지 않음) | |
| `unmet` | 미충족 (제외 조건이면 해당함) | |
| `missing` | 학생 정보가 비어 있음 | "내 정보를 입력해 주세요" |
| `manual` | 사람이 판단해야 하거나 코드가 아직 계산하지 못하는 조건 | "공고 원문을 직접 확인해 주세요" |

`missing`이 된 학생 필드는 `missing_fields`로 모아 챗봇이 되물어요. `manual`은 여기에 넣지 않아요.

**판정 제외 `reasons[].waived`**: 원문상 택일인 조건 묶음(예: "학업성적이 우수하거나 재정사정이 어려운 학생") 중 다른 조건을 충족해 최종 판정에 반영하지 않은 조건이면 `true`예요. 이때도 `result`는 그 조건 자체의 결과(예: `unmet`)를 그대로 둬요. 화면은 "판정 제외"로 따로 표시해요.

**`summary`**: `met`·`unmet`·`missing`·`manual`은 판정 제외가 아닌 조건만 세고, 판정 제외 조건은 `waived`로 따로 세요. `total`은 전체 조건 수라서 `met + unmet + missing + manual + waived = total`이에요.

- `to_check`: 확인할 항목 수. 필수·제외 조건 중 사람 확인(`manual`)과 정보 부족(`missing`)을 더한 값 (우대·판정 제외는 빼요)
- `auto_cleared`: `status`가 `needs_check`이면서, 학생 프로필로 판정할 수 있는 필수·제외 조건은 모두 충족하고 사람 확인 조건만 남았을 때 `true`. 화면은 "자동 판정 조건 모두 충족 · 확인할 항목 N개"로 따로 보여 줘요.
- `/list` 정렬: 지원 가능 → 확인 필요 → 미충족. 확인 필요 안에서는 `auto_cleared` 먼저, 그다음 `to_check`가 적은 순, 같으면 마감 임박순 (마감이 지난 공고는 상태 안에서 맨 뒤)

**지원 가능 기준**: 학생 프로필로 모든 필수·제외 조건이 판정되고 충족할 때만 `eligible`이에요. 실제 공고 31건은 모두 프로필로 알 수 없는 조건(거주 기간, 나이, 가정형편, 휴학 계획 등)이 남아 현재 `eligible`은 0건이에요.

**`check_items`**: 확인 필요일 때 학생 프로필만으로는 알 수 없어 더 확인받아야 하는 정보 목록이에요. 사람 확인 조건은 조건 이름(제외 조건은 `제외 대상: …`), 정보가 비어 있는 조건은 `… 정보 없음`으로 나와요. 개수는 `summary.to_check`와 같고, `/list` 항목에도 같은 값이 들어가요.

`reasons[].evidence`는 공고 원문 근거 객체(`quote`, `page`, `source_id`, `file`)이고 없으면 `null`이에요. `reasons[].field`는 학생 필드명이고, 아직 자동 판정을 지원하지 않는 조건(`manual`)이면 조건 키가 들어가요. `scholarship_name`은 화면 표시용으로 추가한 필드예요.

예시: VS-0001(경제학부 2학년, 기초생활수급·다자녀) × IN-2026-004(DR. BEN KIM 장학금). 프로필로 판정할 수 있는 조건 4개는 모두 충족하고, "2026-2학기까지 휴학·제적" 조건만 사람 확인으로 남아 `auto_cleared: true`, `to_check: 1`이에요.

```json
{
  "student_id": "VS-0001",
  "scholarship_id": "IN-2026-004",
  "scholarship_name": "[장학] DR. BEN KIM 장학생 모집 (~11/17)",
  "status": "needs_check",
  "label": "확인 필요",
  "summary": { "met": 4, "unmet": 0, "missing": 0, "manual": 1, "waived": 0, "total": 5, "to_check": 1, "auto_cleared": true },
  "reasons": [
    { "field": "degree", "type": "required", "label": "학제", "operator": "eq",
      "required": "학부", "actual": "학부", "result": "met",
      "message": "학제 학부는 기준(학부)을 충족해요.",
      "evidence": { "quote": "학부 1~2학년(1~4학기) 재학생", "page": 1, "source_id": "IN-2026-004", "file": "IN-2026-004_notice.pdf" },
      "waived": false },
    { "field": "current_semester", "type": "required", "label": "현재 학기", "operator": "lte",
      "required": 4, "actual": 4, "result": "met",
      "message": "현재 학기 4학기는 기준(4학기 이하)을 충족해요.",
      "evidence": { "quote": "학부 1~2학년(1~4학기) 재학생", "page": 1, "source_id": "IN-2026-004", "file": "IN-2026-004_notice.pdf" },
      "waived": false },
    { "field": "income_bracket", "type": "required", "label": "학자금 지원구간", "operator": "lte",
      "required": 3, "actual": 3, "result": "met",
      "message": "학자금 지원구간 3구간은 기준(3구간 이하)을 충족해요.",
      "evidence": { "quote": "학자금 지원구간 : 차상위계층 혹은 1~3구간 (2026학년도 2학기 기준)", "page": 1, "source_id": "IN-2026-004", "file": "IN-2026-004_notice.pdf" },
      "waived": false },
    { "field": "enrollment_status", "type": "exclude", "label": "학적", "operator": "in",
      "required": ["휴학"], "actual": "재학", "result": "met",
      "message": "학적 재학은 제외 대상(휴학 중 하나)이 아니에요.",
      "evidence": { "quote": "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시", "page": 1, "source_id": "IN-2026-004", "file": "IN-2026-004_notice.pdf" },
      "waived": false },
    { "field": "other", "type": "exclude", "label": "2026학년도 2학기(~2027.02.28)까지 제적", "operator": "manual",
      "required": "2026학년도 2학기(~2027.02.28)까지 제적", "actual": null, "result": "manual",
      "message": "이 조건은 코드로 판정하지 못해요. 공고 원문을 직접 확인해 주세요.",
      "evidence": { "quote": "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시", "page": 1, "source_id": "IN-2026-004", "file": "IN-2026-004_notice.pdf" },
      "waived": false }
  ],
  "missing_fields": [],
  "check_items": ["제외 대상: 2026학년도 2학기(~2027.02.28)까지 제적"]
}
```

택일 조건 예시: EX-2026-018(옥한흠장학회)의 "학업성적이 우수하거나 / 재정사정이 어려운 학생" 중 하나를 충족하면, 충족하지 못한 다른 쪽은 `result`는 그대로(`unmet`) 두고 `waived: true`가 돼요.

판정 기대값: `eval/gold/judge_expectations.json` (가상 학생 12명 × 실제 공고 31건 = 372건, `python eval/eval_judge.py`로 비교)

### 공고 형식과 조건 해석

공고는 `data/scholarships/{internal,external}/<id>.json`이고, 공유 모델 `models.Scholarship`으로 검증해서 읽어요. 조건은 `conditions` 목록의 `Condition`(`type` · `field` · `op` · `value` · `judgeable` · `evidence` · `page` · `exception`)이고, 마감은 `deadlines.school` / `deadlines.foundation`(`+09:00` 포함)이에요. 검수 완료(`review.status: approved`)한 공고만 읽어요.

| `type` | 학생이 조건에 해당하면 | 해당하지 않으면 | 값이 비어 있으면 |
| --- | --- | --- | --- |
| `required` | `met` | `unmet` | `missing` |
| `exclude` | `unmet` (제외 대상) | `met` | `missing` |
| `preferred` | `met` (우대 해당, 상태에 영향 없음) | `unmet` (상태에 영향 없음) | `missing` (상태에 영향 없음) |

`op`는 `>=` `<=` `==` `in` `not_in` `bool` `manual`이에요. 응답의 `operator`에는 `gte` `lte` `eq` `in` `not_in` `bool` `manual`로 내려가요.

> ⚠️ **😎 확인이 필요한 해석** (다르면 `backend/app/services/judge.py`의 해당 부분만 고쳐요. 코드의 `ASSUMPTIONS`에도 같은 목록이 있어요)
> 1. `exclude`: 조건에 해당하면 `unmet`, 해당하지 않으면 `met`으로 읽어요.
> 2. `bool`: `value`(없으면 `true`)와 학생 값이 같으면 "해당"으로 읽어요.
> 3. `judgeable: false`, `op: manual`, `field: other`는 코드로 판정하지 않고 `manual`로 내요.
> 4. `exception`(예외 조항)이 있는 조건이 `unmet`이면 단정하지 않고 `manual`로 내요. 예외에 해당할 수 있어서 "미충족"이라 말하지 않으려는 거예요. 끄려면 `EXCEPTION_DOWNGRADES_UNMET = False`.
> 5. `department`의 `in`/`not_in`은 학생 학과가 목록과 같거나 목록의 학부명을 포함하면 "해당"으로 읽어요 (예: `경영학부 경영학전공` ⊃ `경영학부`).
> 6. 학생 값이 여러 개인 필드(`special_status`, `activities`)의 `in`/`not_in`은 하나라도 목록에 있으면 "해당"으로 읽어요. `[]`는 "확인된 해당 없음", `null`은 "정보 없음"이에요.
> 7. `duplicate_policy`(중복 수혜)는 학생 쪽에 수혜 이력 필드가 없어서 판정에 쓰지 않아요.
> 8. 조건 연결표(`data/condition_links.json`)가 있으면 공고 원문 조건 대신 연결된 판정 규칙으로 판정해요.
> 9. 지원 가능은 학생 프로필로 모든 필수·제외 조건이 판정되고 충족할 때만 내요. 프로필로 알 수 없는 조건은 `manual`로 두고 `check_items`에 넣어요.
> 10. 택일 묶음(`condition_links.json`의 `groups`) 중 하나라도 `met`이면 나머지는 `waived: true`로 표시하고 `status`에 반영하지 않아요.
> 11. 연결표 항목의 `uncertain_values`에 학생 값이 있으면 `met`/`unmet` 대신 `manual`로 내요. 예: 이공계 해당 여부가 갈리는 의류학과·식품영양학과·약학부(IN-2026-001), 공고 학과명과 이름이 다른 기계시스템학부·신소재물리전공(EX-2026-021), 기준 시점에 따라 '9학기 진학자' 해당 여부가 갈리는 현재 8학기·10학기 이상(EX-2026-024). 복수전공처럼 값이 여러 개일 때 확실히 해당하는 값이 하나라도 있으면 그대로 `met`이에요.

### 판정에 덧씌우는 데이터 (공고 파일은 그대로)

승인된 공고 조건표(`data/scholarships`)는 원문 기준이라 고치지 않아요. 판정할 때만 아래 파일을 덧씌워요. 모든 항목은 `evidence`(원문 문구)가 공고 조건과 정확히 같을 때만 적용되고, 다르면 건너뛰고 경고를 남겨요.

| 파일 | 내용 | 코드 |
| --- | --- | --- |
| `data/condition_links.json` `links` | 사람 확인으로 저장된 조건 중 학생 프로필 값으로 객관적으로 확인되는 조건을 학생 필드에 연결(`map`), 또는 해석이 필요한 자동 판정 조건을 확인 필요로 낮춤(`manual`). 저장값 형태나 비교 방식이 원문과 다른 조건도 여기서 바로잡아요 | `backend/app/services/condition_links.py` |
| `data/condition_links.json` `groups` | 원문상 택일인 조건 묶음 | 같은 파일 |


## /dday

`GET /dday?scholarship_id=EX-2026-026` → `DdayResponse`

교내 마감(`school`)과 재단 마감(`foundation`)을 따로 계산해요. 한국 시간 기준이고, 없는 쪽은 `null`이에요.

- 마감일만 있으면 그날 23:59:59까지 유효 (`D-DAY`). `YYYY-MM-DDTHH:MM`이면 그 시각까지.
- `label`: `D-3` / `D-DAY` / `마감`. `days_left`는 달력 기준이고 지났으면 음수예요.

예시 (2026-11-24 기준: 교내 마감은 지났고 재단 마감은 남음)

```json
{
  "scholarship_id": "EX-2026-026",
  "school": { "deadline": "2026-11-11T11:00:00+09:00", "days_left": -13, "closed": true, "label": "마감" },
  "foundation": { "deadline": "2026-12-16T23:59:00+09:00", "days_left": 22, "closed": false, "label": "D-22" }
}
```

## /mock-portal

TODO

## /chat/counsel · 챗봇 입력 형식

> 담당: ③ SNOWCHAT · 코드: `backend/app/routers/chat.py`, `backend/app/snowchat/messages.py` · 프롬프트: `studio/counsel/explain_agent.md`

`POST /chat/counsel` → SNOWCHAT 상담 챗봇(Studio 58345). 판정은 코드가 하고, 챗봇은 설명만 해요.

1. 프론트가 `{student_id, scholarship_id, question, history}`를 보내요.
2. 서버가 `/judge`·`/dday`와 같은 코드로 `JudgeResult`와 D-day를 **다시 계산해요**. 프론트가 보낸 판정은 받지 않아요.
3. `JudgeResult`를 아래 **맥락 블록**으로 바꿔서, 보내는 메시지 중 첫 user 메시지 앞에 붙여요.
4. 응답의 `status`, `label`, `missing_fields`는 `JudgeResult` 값 그대로예요. 챗봇이 판정을 바꿀 수 없어요.

### 요청·응답

요청

```json
{
  "student_id": "VS-0007",
  "scholarship_id": "IN-2026-004",
  "question": "3구간이면요?",
  "history": [
    { "role": "user", "content": "지원할 수 있어요?" },
    { "role": "assistant", "content": "학자금 지원구간을 알려 주세요." }
  ]
}
```

응답

```json
{
  "request_id": "3f9c1a2b7d4e",
  "answer": "…",
  "status": "needs_check",
  "label": "확인 필요",
  "missing_fields": ["income_bracket"],
  "credits": 5.3,
  "elapsed_ms": 4210
}
```

- `question` 1~1000자. `history`는 오래된 것부터, 항목마다 1~4000자, 최대 40개 (실제로 보내는 건 최근 6개)
- `history`의 `role`은 `user` / `assistant`만 받아요. 대화 기록은 프론트가 보관해요. 서버와 SNOWCHAT은 저장하지 않아요.
- `credits`는 SNOWCHAT 응답에 없으면 `null`이에요.

| HTTP | 언제 | 화면 처리 |
| --- | --- | --- |
| 404 / 500 | 학생·장학금이 없거나 데이터 오류 (`/judge`와 같음) | |
| 422 | 질문이 비었거나 형식이 틀림 | |
| 400 | SNOWCHAT 콘텐츠 안전 필터가 질문을 거부함 (같은 질문은 다시 보내도 거부됨) | `detail` 안내대로 질문을 바꿔 다시 입력 (다시 시도 버튼 없음) |
| 429 | SNOWCHAT 속도 제한 (챗봇 채팅은 키 주인 계정 기준 분당 30건). `Retry-After` 헤더에 기다릴 초가 있으면 그대로 넘김 | 잠시 후 다시 시도 버튼 |
| 503 | `SNOWCHAT_API_KEY`가 없음 / 크레딧 소진 / SNOWCHAT 점검 중 | 조건별 `message`를 대신 보여 줌 |
| 504 | 챗봇 응답 시간 초과 (기본 30초, 재시도 안 함) | 다시 시도 버튼 |
| 502 | 챗봇 API 오류나 연결 실패 (SNOWCHAT 502와 연결 오류만 서버가 1번 재시도) | 다시 시도 버튼 |

오류 구분은 SNOWCHAT 공식 문서([API로 챗봇 호출](https://docs.mindlogic.ai/docs/sookmyung/baze/product/api-access), [에러 가이드](https://docs.mindlogic.ai/docs/sookmyung/api-gateway/reference/errors))를 따라요. 배포 서버는 `ssa-main` 키 하나로 호출하기 때문에, 분당 30건 제한은 서비스 전체에 걸려요.

### 맥락 블록: JudgeResult 필드 → 줄

| 줄 | 쓰는 필드 | 규칙 |
| --- | --- | --- |
| `[장학금]` | `scholarship_name`(없으면 `scholarship_id`), `scholarship_id`, `/dday`의 `school`·`foundation` `label`·`deadline` | 없는 마감은 빼요 |
| `[판정]` | `label`, `status`, `summary.met/unmet/missing/manual/waived/total` | `waived`가 0이면 "판정 제외"는 빼요 |
| `[확인할 조건]` | `reasons` 중 `waived = false`이고 `result ≠ met`의 `label`, `type`, `result`, `operator`+`required`, `actual`, `evidence.quote`, `evidence.page` | `unmet` → `missing` → `manual` 순서. `evidence`가 없으면 근거를 빼요. 해당 조건이 없으면 "없음" |
| `[충족한 조건]` | `reasons` 중 `waived = false`이고 `result = met`의 `label(actual)` | 근거는 빼요 (토큰 절약) |
| `[판정 제외(택일)]` | `reasons` 중 `waived = true`의 `label(result)` | 판정 제외 조건이 없으면 줄을 빼요 |
| `[되물을 정보]` | `missing_fields` → 같은 `field`의 `reasons[].label` | `manual`은 넣지 않아요 (원문 확인으로 안내) |
| `[학생 질문]` | 요청의 `question` | |

값 바꾸기
- `type`: required → 필수, exclude → 제외, preferred → 우대
- `result`: met → 충족, unmet → 미충족, missing → 정보 부족, manual → 직접 확인
- `operator`: gte → "X 이상", lte → "X 이하", in → "A/B 중 하나", not_in → "A/B 제외", eq나 없음 → 값 그대로
- `actual`이 null이면 "값 없음"
- `evidence`: `근거 "원문 문구" (원문 위치)`. 원문 위치는 `evidence.file`(공고 조건의 `file`)을 학생이 알아볼 이름으로 바꾼 것 + 쪽수예요
  - `<ID>_notice.pdf` → 공고문, `<ID>_guide.pdf` → 안내문, `*_essay_form` → 자기소개서 양식 (규칙은 `messages.py`의 `source_label`)
  - 같은 종류가 여러 개면 번호를 붙이고 쉼표로 쪽수를 나눠요: `<ID>_notice_2.pdf`, 3쪽 → `(공고문 2, 3쪽)`
  - `file`이 null이면 공고 원문이라 `(공고문 1쪽)`, 판정 결과에 `file` 항목 자체가 없으면 어느 파일인지 몰라서 `(원문 1쪽)`

넣지 않는 것
- `reasons[].message`: 위 줄과 내용이 겹쳐요
- `field`, `operator`의 원래 키
- 학생 프로필 전체: 판정에 쓴 값만 `actual`로 들어가요
- 규칙 문장("판정을 바꾸지 말 것", "근거를 인용할 것"): Studio 에이전트 프롬프트(`studio/counsel/`)에 둬요

> 🐹 판정 코드를 조건표 v1로 옮길 때 `reasons`의 필드 이름(`type`, `result`, `label` 등)이나 `routers/judge.py`의 `read_judge`·`read_dday`가 바뀌면 `messages.py`·`routers/chat.py`도 같이 고쳐야 해요.

### 예시 (2026-11-24 기준 D-day)

VS-0001 × IN-2026-004 · 확인 필요 (자동 판정 조건 모두 충족, 확인할 항목 1개)

```
[장학금] [장학] DR. BEN KIM 장학생 모집 (~11/17) (IN-2026-004) · 교내 마감 마감 (2026-11-17 23:59:00+09:00)
[판정] 확인 필요 (needs_check) — 충족 4 · 미충족 0 · 정보 부족 0 · 직접 확인 1 (전체 5)
[확인할 조건]
- 2026학년도 2학기(~2027.02.28)까지 제적 | 제외 | 직접 확인 | 기준 2026학년도 2학기(~2027.02.28)까지 제적 | 학생 값 없음 | 근거 "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시" (공고문 1쪽)
[충족한 조건] 학제(학부), 현재 학기(4), 학자금 지원구간(3), 학적(재학)
[되물을 정보] 없음
```

VS-0007 × IN-2026-004 · 확인 필요 (학자금 지원구간 정보 없음, 제적 여부는 직접 확인)

```
[장학금] [장학] DR. BEN KIM 장학생 모집 (~11/17) (IN-2026-004) · 교내 마감 마감 (2026-11-17 23:59:00+09:00)
[판정] 확인 필요 (needs_check) — 충족 3 · 미충족 0 · 정보 부족 1 · 직접 확인 1 (전체 5)
[확인할 조건]
- 학자금 지원구간 | 필수 | 정보 부족 | 기준 3 이하 | 학생 값 없음 | 근거 "학자금 지원구간 : 차상위계층 혹은 1~3구간 (2026학년도 2학기 기준)" (공고문 1쪽)
- 2026학년도 2학기(~2027.02.28)까지 제적 | 제외 | 직접 확인 | 기준 2026학년도 2학기(~2027.02.28)까지 제적 | 학생 값 없음 | 근거 "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시" (공고문 1쪽)
[충족한 조건] 학제(학부), 현재 학기(4), 학적(재학)
[되물을 정보] 학자금 지원구간
```

VS-0012 × EX-2026-017 · 미충족 (휴학 중)

```
[장학금] 2027년도 제2기 장학생 모집 공고 (EX-2026-017) · 재단 마감 마감 (2026-11-13 23:59:00+09:00)
[판정] 미충족 (ineligible) — 충족 0 · 미충족 1 · 정보 부족 0 · 직접 확인 1 (전체 2)
[확인할 조건]
- 학적 | 필수 | 미충족 | 기준 재학 | 학생 휴학 | 근거 "엔지니어링 및 에너지 분야 관련 학과 재학생" (공고문 1쪽)
- 엔지니어링 및 에너지 분야 관련 학과 | 필수 | 직접 확인 | 기준 엔지니어링 및 에너지 분야 관련 학과 | 학생 값 없음 | 근거 "엔지니어링 및 에너지 분야 관련 학과 재학생" (공고문 1쪽)
[충족한 조건] 없음
[되물을 정보] 없음
```

### 대화가 이어질 때 (되묻기)

- 서버는 최근 6개만 보내요. 맨 앞이 assistant면 user가 나올 때까지 버려요.
- 맥락 블록은 매 호출 다시 만들고, 첫 user 메시지 앞에 **한 번만** 붙여요. 그다음 메시지는 학생 질문만 보내요.
- 학생이 빠진 값을 말해도("3구간이에요") 판정은 그대로예요. 챗봇은 "포털 정보 기준으로는 확인 필요, 3구간이 맞다면 학자금 지원구간 기준 충족"처럼 조건부로만 설명해요.

VS-0007 두 번째 질문 때 SNOWCHAT에 보내는 `messages`

```json
[
  { "role": "user", "content": "[장학금] … (위 VS-0007 블록) …\n[되물을 정보] 학자금 지원구간\n\n[학생 질문] 지원할 수 있어요?" },
  { "role": "assistant", "content": "학자금 지원구간을 알려 주세요." },
  { "role": "user", "content": "3구간이면요?" }
]
```

### 환경변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `SNOWCHAT_API_KEY` | 없음 (필수) | 없으면 503 |
| `SNOWCHAT_BASE_URL` | `https://factchat-cloud.mindlogic.ai/v1/gateway` | |
| `SNOWCHAT_COUNSEL_CHATBOT_ID` | `58345` | 비어 있으면 기본값 |
| `SNOWCHAT_TIMEOUT_SECONDS` | `30` | |
| `SSA_LLM_LOG_PATH` | 없음 | 지정하면 크레딧 로그를 이 파일에도 한 줄씩 남겨요 (질문·답변 본문은 남기지 않음) |
