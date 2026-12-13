# API 명세 요약

> 담당: ① 백엔드·판정

서버를 실행한 뒤 `/docs`에서 자동 생성 문서를 볼 수 있어요. 이 파일에는 요청·응답 예시를 정리해요.

## /list

`GET /list?student_id=VS-0001[&status=eligible]` → `ListResponse` (`backend/app/judge_models.py`)

학생 1명을 등록된 모든 장학금에 판정해서 돌려줘요 (AI 호출 없음).

- **정렬**: 지원 가능 → 확인 전 → 지원 불가. 확인 전 안에서는 자동 판정 조건을 모두 충족한 공고(`summary.auto_cleared`)가 먼저, 그다음 확인할 항목(`summary.to_check`)이 적은 순. 그다음 남은 마감 중 가장 빠른 날 순. 마감이 지난 공고, 마감일 없는 공고는 상태 안에서 맨 뒤.
- **`status` 필터**: `eligible` / `needs_check` / `ineligible`. `counts`는 필터와 상관없이 전체 기준이에요.
- **`dday`**: 카드 배지용 대표 라벨 (`D-3`, `D-DAY`, `마감`, 마감 정보 없으면 `null`). 교내·재단 중 아직 안 지난 마감 가운데 가장 빠른 것 기준이에요.
- **`dday_school` / `dday_foundation`**: 교내·재단 마감을 따로 계산한 값. 없으면 `null`.
- **`closed`**: 가진 마감이 모두 지났을 때만 `true`.
- **`warnings`**: 읽지 못해 건너뛴 공고 목록. 공고 형식(`models.Scholarship`)과 다르거나 검수 전(`draft`)이면 여기에 이유가 나와요. 비어 있어야 정상이에요.

#### 목록 화면용 필터·페이지

`GET /list?student_id=VS-0001&source=external&category=생활&exclude_closed=true&sort=deadline&page=2&size=10`

판정·정렬은 전체 공고로 먼저 하고, 조건을 적용한 뒤 `page`·`size`로 잘라요. 그래서 페이지가 달라도 순서가 이어져요. **`page`를 주지 않으면 지금처럼 전체를 한 번에 보내요** (알림·스크랩·캘린더처럼 전체가 필요한 화면은 그대로 써요).

| 조건 | 값 | 설명 |
| --- | --- | --- |
| `q` | 100자까지 | **공고명 또는 주관 기관명(`organization`) 부분 일치**. 비교할 때만 앞뒤 공백·띄어쓰기·대소문자를 무시하고(`숙명 장학` = `숙명장학`), `(재)`는 `재단`으로 봐요(`재단`으로 검색해도 `(재)인제군장학회`가 걸림). 교내 공고는 기관명이 부서(예: `학생지원센터`)라서 `숙명여자대학교`로도 찾아요. 빈 검색어는 검색하지 않은 것과 같아요. 다른 조건과 함께 적용하고, 상태 탭 숫자(`filtered_counts`)에도 반영돼요. 기관명은 응답에 넣지 않아요(목록 카드에 표시하지 않음). 관리자 대기열(`/admin/scholarships?q=`)도 같은 규칙이고 공고 id도 함께 찾아요 |
| `source` | `internal` / `external` | 교내·교외 |
| `category` | `성적`·`생활`·`유학`·`근로`·`활동`·`기타` | 장학 유형 |
| `exclude_closed` | `true` / `false`(기본) | 마감된 공고 빼기 |
| `period` | `open` / `closed` | 현재 진행 / 지난 마감만 |
| `sort` | `recommended`(기본) / `deadline` | 추천순(위 정렬) / 마감 임박순(남은 마감 → 상시·마감일 없음 → 마감 지남) |
| `page` | 1 이상 | 마지막 페이지보다 크면 마지막 페이지를 보내요. 0·음수는 422 |
| `size` | 1~50, 기본 10 | `page`를 줄 때만 써요 |

응답에 더해지는 값: `total`(조건 적용 후 공고 수), `page`·`size`·`total_pages`(`page`를 안 주면 `null`), `filtered_counts`(교내·교외·유형·마감 제외를 적용하고 `status`는 적용하기 전 상태별 개수 → 상태 탭 숫자), `categories`(전체 공고에 있는 유형, 유형 필터 버튼 순서).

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
      "status": "needs_check", "label": "확인 전",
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
| `needs_check` | 확인 전 | `unmet` 없음 + `missing` 또는 `manual` 1개 이상 |
| `ineligible` | 지원 불가 | `unmet` 1개 이상 (정보 부족이 있어도 지원 불가 우선) |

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
- `/list` 정렬: 지원 가능 → 확인 전 → 지원 불가. 확인 전 안에서는 `auto_cleared` 먼저, 그다음 `to_check`가 적은 순, 같으면 마감 임박순 (마감이 지난 공고는 상태 안에서 맨 뒤)

**지원 가능 기준**: 학생 프로필로 모든 필수·제외 조건이 판정되고 충족할 때만 `eligible`이에요. 실제 공고 31건은 모두 프로필로 알 수 없는 조건(거주 기간, 나이, 가정형편, 휴학 계획 등)이 남아 현재 `eligible`은 0건이에요.

**`check_items`**: 확인 전일 때 학생 프로필만으로는 알 수 없어 더 확인받아야 하는 정보 목록이에요. 사람 확인 조건은 조건 이름(제외 조건은 `제외 대상: …`), 정보가 비어 있는 조건은 `… 정보 없음`으로 나와요. 개수는 `summary.to_check`와 같고, `/list` 항목에도 같은 값이 들어가요.

`reasons[].evidence`는 공고 원문 근거 객체(`quote`, `page`, `source_id`, `file`)이고 없으면 `null`이에요. `reasons[].field`는 학생 필드명이고, 아직 자동 판정을 지원하지 않는 조건(`manual`)이면 조건 키가 들어가요. `scholarship_name`은 화면 표시용으로 추가한 필드예요.

예시: VS-0001(경제학부 2학년, 기초생활수급·다자녀) × IN-2026-004(DR. BEN KIM 장학금). 프로필로 판정할 수 있는 조건 4개는 모두 충족하고, "2026-2학기까지 휴학·제적" 조건만 사람 확인으로 남아 `auto_cleared: true`, `to_check: 1`이에요.

```json
{
  "student_id": "VS-0001",
  "scholarship_id": "IN-2026-004",
  "scholarship_name": "[장학] DR. BEN KIM 장학생 모집 (~11/17)",
  "status": "needs_check",
  "label": "확인 전",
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

판정 검토표: `eval/reports/judge_review.md` (가상 학생 프로필과 실제 공고별 조건 충족 여부를 `python eval/eval_judge_review.py`로 생성)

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
> 7. `duplicate_policy`(중복 수혜)는 **판정에 넣지 않고 안내만 해요**(팀 합의, 12/1). 정책 문구가 공고마다 제각각이고, 허용 기준이 "별도로 정한 기준"이라 코드로 판정할 자료가 없어서예요. 화면·챗봇이 공고의 `duplicate_policy`와 함께 이 안내 문구를 쓰면 돼요: **"장학금은 원칙적으로 중복해서 받을 수 없어요(장학금 규정 제13조). 허용되는지는 공고와 장학팀에 확인해 주세요."** (근거: 장학금 규정 제13조는 "이중 지급 불가, 장학위원회가 정한 경우 허용, 외부장학금은 해당 기관이 인정하면 가능", 내규 제3조는 허용 기준을 "별도"에 맡겨요.) 구조화는 동결 이후 과제예요.
> 8. 조건 연결표(`data/condition_links.json`)가 있으면 공고 원문 조건 대신 연결된 판정 규칙으로 판정해요.
> 9. 지원 가능은 학생 프로필로 모든 필수·제외 조건이 판정되고 충족할 때만 내요. 프로필로 알 수 없는 조건은 `manual`로 두고 `check_items`에 넣어요.
> 10. 택일 묶음(`condition_links.json`의 `groups`) 중 하나라도 `met`이면 나머지는 `waived: true`로 표시하고 `status`에 반영하지 않아요.
> 11. 연결표 항목의 `uncertain_values`에 학생 값이 있으면 `met`/`unmet` 대신 `manual`로 내요. 예: 이공계 해당 여부가 갈리는 의류학과·식품영양학과·약학부(IN-2026-001), 공고 학과명과 이름이 다른 기계시스템학부·신소재물리전공(EX-2026-021), 기준 시점에 따라 '9학기 진학자' 해당 여부가 갈리는 현재 8학기·10학기 이상(EX-2026-024). 복수전공처럼 값이 여러 개일 때 확실히 해당하는 값이 하나라도 있으면 그대로 `met`이에요.

### 대전제 (교내장학 공통 조건)

공고마다 적혀 있지 않지만 모든 교내장학에 적용되는 조건을 **공고 조건보다 먼저** 검사해요 (`backend/app/services/prerequisites.py`, 규칙 데이터는 `data/prerequisites.json`). 지금은 **정규학기 재학** 하나예요.

- **근거**: 「장학금 지급에 관한 내규」(2026.01.15) **제2조** "장학금은 신입생 및 정규학기 재학생에게 지급하는 것을 원칙으로 한다."
- **규칙**: 일반 학부 **1~8학기**, 6년제 약학부 **1~12학기** (상한은 `program_length_years × 2`, 수업 연한을 모르면 8). 지금 학기(`current_semester`)가 상한을 넘으면 **미충족**이에요. `current_semester`가 없으면 `completed_semesters + 1`로 계산하고, 둘 다 없으면 **정보 부족**(확인 필요)이에요
- **적용 대상**: 교내 공고(`source: internal`)와 **학부생**만이에요. 외부 공고와 대학원생은 검사하지 않아요 (내규를 확인하기 전에는 규칙으로 정하지 않아요). 학제를 모르는 학생도 검사하지 않아요
- **예외** (내규 제2조 제1·2호): 공고명에 **산학연수·GKS·정부초청·숙명글로벌인재·조교장학·명재대학원**이 들어 있으면 수업연한을 넘은 학기여도 이 규칙을 적용하지 않아요. 공고명의 키워드로 판단해서, 새 공고가 들어오면 예외 대상인지 확인해 주세요. 지금 실제 교내 공고 5건 중 예외 대상은 없어요
- **응답 모양**: 공고 조건과 같은 `reasons` 한 줄(`ConditionReason`)로 **맨 앞에** 와요 (모델 변경 없음). 학생이 규칙을 지키면 **아무것도 더하지 않아서** 공고의 조건 수·판정 요약이 바뀌지 않아요. 지키지 않았을 때만 `summary.unmet`·`summary.total`이 1씩 늘어요
  - 화면에서 구분하려면 `reasons[].evidence.source_id`가 **`prerequisite:`로 시작하는** 줄을 "공통 조건(대전제)" 박스로 보여 주면 돼요 (`prerequisite:regular-semesters`). `label`은 "정규학기 재학 (대전제)", `field`는 `current_semester`예요
  - 미충족 예: `{ "result": "unmet", "required": 8, "actual": 9, "message": "교내장학은 신입생과 정규학기 재학생에게 지급하는 것이 원칙이에요(장학금 지급에 관한 내규 제2조). 수업연한(8학기)을 넘은 9학기라 지원할 수 없어요. 일부 장학금은 예외가 있으니 공고 원문도 확인해 주세요.", "evidence": { "quote": "장학금은 신입생 및 정규학기 재학생에게 지급하는 것을 원칙으로 한다. (장학금 지급에 관한 내규(2026.01.15) 제2조)", "source_id": "prerequisite:regular-semesters" } }`
  - 정보 부족이면 `check_items`에 "현재 학기 정보 없음"이 들어가고 `missing_fields`에 `current_semester`가 들어가요
- `/list`, `/export`, 챗봇 상담 맥락, 알림의 판정이 모두 같은 `judge()` 결과를 쓰니 따로 바꿀 것이 없어요
- **한계**: 정규학기의 숫자(8·12학기)는 내규의 "수업연한 초과 학기"라는 표현과 장학팀 인터뷰로 정리한 값이고, 수업연한 자체는 학칙에 있어 확인하지 못했어요. 내규 제17조에 따라 **장학위원회가 따로 정한 예외는 이 데이터에 없어요**. 대학원생과 휴학생에 관한 규칙은 확인 전에는 넣지 않았어요
- 시연용으로 **9학기 학생 VS-0013**(경영학부, 수업연한 4년)이 있어요. 교내 공고 5건은 모두 대전제로 미충족, 외부 공고는 공고 조건대로 판정돼요. 나머지 가상 학생 12명은 모두 8학기 이하라 대전제에 걸리지 않아요

### 판정에 덧씌우는 데이터 (공고 파일은 그대로)

승인된 공고 조건표(`data/scholarships`)는 원문 기준이라 고치지 않아요. 판정할 때만 아래 파일을 덧씌워요. 모든 항목은 `evidence`(원문 문구)가 공고 조건과 정확히 같을 때만 적용되고, 다르면 건너뛰고 경고를 남겨요.

| 파일 | 내용 | 코드 |
| --- | --- | --- |
| `data/condition_links.json` `links` | 사람 확인으로 저장된 조건 중 학생 프로필 값으로 객관적으로 확인되는 조건을 학생 필드에 연결(`map`), 또는 해석이 필요한 자동 판정 조건을 확인 필요로 낮춤(`manual`). 저장값 형태나 비교 방식이 원문과 다른 조건도 여기서 바로잡아요 | `backend/app/services/condition_links.py` |
| `data/condition_links.json` `groups` | 원문상 택일인 조건 묶음 | 같은 파일 |


### PUT /judge/checks · 학생이 직접 확인한 조건 (판정에 반영)

코드가 판정하지 못하는 **직접 확인(`manual`) 조건**을 학생이 공고 원문을 보고 확인하면, 그 결과를 서버에 저장하고 판정에 반영해요. 목록·상세·캘린더·알림·챗봇이 모두 같은 판정을 봐요. (12/11부터. 그 전의 브라우저 셀프 체크 `lib/selfCheck.ts`는 없앴어요)

요청 `{"student_id": "VS-0001", "scholarship_id": "EX-2026-025", "key": "<reasons[].check_key>", "value": "met" | "unmet" | null}` → 다시 판정한 `JudgeResult`
- `met`: 필수 조건 충족 / 제외 대상 아님. `unmet`: 필수 조건 충족 못 함 / 제외 대상에 해당 → **지원 불가**. `null`: 되돌리기
- 화면 버튼: 필수 조건은 [충족해요] [충족하지 않아요], 제외 조건은 [해당하지 않아요] [해당해요] (`components/common/CheckButtons.tsx`)
- **직접 확인 조건만 받아요.** 정보 부족(`missing`)·우대·판정 제외·없는 키는 422예요. 정보 부족은 프로필(SSA 직접 입력)이나 「포털 정보 가져오기」로만 채워요.
- 404: 없는 학생·공고
- `reasons[]`에 두 필드가 있어요.
  - `check_key`: 정보 부족·직접 확인 조건의 키 (`check_items` 문구, 같은 문구가 또 나오면 `#2`). 확인한 뒤에도 같아요. 관리자가 조건 문구를 고치면 키가 바뀌어 확인이 풀려요(다시 확인).
  - `checked_by_student`: 학생이 확인해서 `result`가 `met`·`unmet`이 된 조건. 화면은 「직접 확인함」과 [되돌리기]로 보여 줘요.
- 저장: `condition_checks` 테이블 (시드가 지우지 않음, DB가 없으면 서버 메모리). `services/condition_checks.py`

## /scholarships/{id} · 공고 상세와 마지막 확인 시각

`GET /scholarships/{id}` → `ScholarshipDetail` (응답 모델은 `app/routers/scholarships.py`, 공유 모델 `Scholarship`은 그대로이고 응답에서만 두 값을 더해요)

- 공고 전체(`Scholarship`)에 **학생에게 보여 줄 확인 시각 2개**가 더해져요. `/list`의 각 줄(그래서 `/scraps`의 `item`도)에도 같은 두 값이 있어요

| 필드 | 뜻 | 값 |
| --- | --- | --- |
| `last_verified_at` | **장학팀이 이 공고를 마지막으로 확인한 시각** | 관리자가 승인한 적이 있으면 그 시각(한국 시간 `2026-12-01T14:30:00+09:00`), 없으면 공고 검수일(**날짜만** `2026-11-23`), 그것도 없으면 `null` |
| `attachments` | 첨부파일 목록. `available`이 false면 서버에 파일이 없어요 (링크를 만들지 마세요) | `name`·`label`·`size`·`available`·`inline`·`file_id` |
| `changed_at` | **승인하면서 내용이 실제로 바뀐** 마지막 시각 | 바뀐 적이 없으면 `null`. 화면의 "변경됨" 배지·"공고 내용이 바뀌었어요" 안내에 쓰세요 |

- **갱신 규칙**: 관리자가 **승인**하면 `last_verified_at`이 갱신돼요. 승인했는데 바뀐 항목이 없으면(확인만 한 승인) `last_verified_at`만 갱신되고 `changed_at`은 그대로예요. 수정본 저장·수정 취소는 학생에게 보이는 값을 바꾸지 않아요. 확인 필요로 숨겼다가 다시 승인하면 `last_verified_at`이 새로 갱신돼요
- **형식 주의**: 날짜만 있는 값(`YYYY-MM-DD`)과 시각이 있는 값(`...+09:00`)이 섞여 있을 수 있어요. 화면은 둘 다 읽을 수 있게(날짜만 있으면 "2026.11.23 확인"처럼) 보여 주세요. 날짜만 있는 값을 시각으로 바꿔 만들어 내지 않아요
- DB가 없거나 검수 기록을 읽지 못하면 공고 검수일만 써요(학생 API는 계속 동작해요)
- 계획서의 "학생 화면에 마지막 확인 시각·변경됨 배지, 챗봇 답변에 마지막 확인 시각"에 쓰는 값이에요. 챗봇 맥락(`/chat/counsel`)에 이 값을 넣을지는 🐰가 정해요(지금은 넣지 않았어요)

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

## /history · 예년 공고 시기

`GET /history?scholarship_id=EX-2026-022` → `HistoryResponse` (응답 모델은 `app/routers/history.py`, `models.py`는 그대로)

**목적**: "작년 이맘때쯤 이런 공고가 올라왔다"를 알려서, 관심 있는 학생이 다음 공고가 올라올 시기를 예측해 미리 준비하게 해요. 그래서 월 단위 패턴이 잘 보이도록 만들었어요. 화면 문구도 "곧 모집해요"가 아니라 "예년에는 이 시기에 있었어요"로 써 주세요(올해 공고 일정을 단정하는 값이 아니에요).

공고의 `group_id`와 같은 지난 회차를 `data/history.csv`에서 찾아, 해마다 언제 공고·모집을 했는지 알려 줘요. 없는 `scholarship_id`는 404, 빠뜨리면 422예요.

- `status`: `has_history`(지난 공고 있음) / `no_history`(지난 공고 없음) / `rolling`(연중 수시 모집, 시기를 계산하지 않음)
- `message`: 화면에 그대로 쓸 수 있는 한 줄. 예) `작년 9월 20일 공고 게시`, `최근 3년 모두 9월~10월에 있었어요`, `지난 공고 없음`, `연중 수시 모집`
- **기준 날짜**는 `recruit_start`, 없으면 `posted_at`이에요. 어느 쪽을 썼는지는 회차마다 `basis`로 알려 줘요 (`recruit_start`=모집 시작, `posted_at`=공고 게시. 교내 공고는 게시일뿐이라 모집 기간이 아니에요). 둘 다 없는 줄은 시기를 계산하지 않아요
- **범위**는 최근 3년(`from_year`~`to_year`)이에요. 오늘로부터 36개월이 아니라 `reference_year`(지금 공고가 속한 해. 모집 시작 → 게시일 → 올해 순서) 직전 3개 달력 연도라서, 날마다 결과가 달라지지 않고 "작년·재작년·3년 전"으로 읽혀요. `reference_year` 이후의 줄은 빼요. 이력표에는 올해 공고도 들어 있기 때문이에요
- `typical`은 해마다 회차가 한 번뿐이고 2년 이상 있을 때의 월 범위예요. **같은 해에 회차가 둘 이상이면 `null`**이고, 그 해는 `multi_round_years`에 들어 있어요 (3월·9월을 3~9월로 읽으면 틀리기 때문)
- `rounds`: 지난 회차 목록(최신 순). 이름, 기준 날짜, `basis`, 게시일·모집 시작·모집 마감, 원문 링크(`source_url`)

예시

```json
{
  "scholarship_id": "EX-2026-022",
  "group_id": "DAESAN-SCHOLARSHIP",
  "status": "has_history",
  "message": "최근 3년 모두 9월에 있었어요",
  "reference_year": 2026,
  "from_year": 2023,
  "to_year": 2025,
  "typical": { "month_from": 9, "month_to": 9, "years": [2023, 2024, 2025] },
  "multi_round_years": [],
  "rounds": [
    { "name": "2026 대산농촌재단 장학생 선발 안내", "source": "external", "date": "2025-09-24", "basis": "posted_at", "posted_at": "2025-09-24", "recruit_start": null, "recruit_end": null, "source_url": "https://snowe.sookmyung.ac.kr/bbs5/boards/notice/1197673" }
  ]
}
```

## /export · Markdown 내보내기

`GET /export?student_id=VS-0001` → `ExportResponse` (응답 모델은 `app/routers/export.py`, `models.py`는 그대로)

학생 맞춤 장학금 후보와 준비 서류를 **노션 등에 붙여넣기 좋은 Markdown**으로 만들어요. 저장된 공고·발급처 데이터와 코드 판정 결과로만 만들고 AI는 부르지 않아요. SNOWCHAT 챗봇이 표를 그대로 출력할 때도 쓸 수 있어요.

- 쿼리: `student_id`(필수), `scholarship_ids`(쉼표로 구분한 공고 id, 비우면 후보 전체), `include_closed`(마감 포함, 기본 false), `include_ineligible`(지원 불가 포함, 기본 false)
- **후보**는 지원 가능·확인 전이면서 마감 전인 공고예요. 순서는 `/list`와 같아요. `scholarship_ids`를 주면 그 공고를 그대로(필터 무시) 내보내요
- 없는 학생은 404, 없는 공고 id는 404(어떤 id가 없는지 메시지에 적어요), `student_id`가 없으면 422
- 응답: `count`(표에 들어간 장학금 수), `scholarship_ids`(표와 같은 순서), `markdown`
- Markdown 구성
  - 맨 위에 기준일·학생, 그리고 "판정은 코드가 계산한 결과이고 확인 전은 직접 확인할 조건이 남았다는 뜻"이라는 안내
  - 표 `마감 | 장학금 | 판정 | 준비 서류 | 원문`. 판정 칸은 `확인 필요 (자동 판정 조건 모두 충족 · 정보 부족: … · 직접 확인 N개)`처럼 남은 확인을 적어서 **지원 가능을 단정하지 않아요**. 준비 서류 칸은 `성적증명서 외 2`(필수 서류 이름은 괄호 설명을 떼고 24자까지)
  - `## 공고별 준비 서류`: 공고마다 판정, 교내·재단 마감, **직접 확인할 것**과 **준비 서류**를 `- [ ]` 체크리스트로. 서류에는 필수·선택, 직접 준비/발급처, 발급 방법, 발급 소요 영업일, "늦어도 MM-DD까지 발급 시작"(마감에서 영업일 역산), 발급처 링크가 들어가요
- 표 칸 안의 `|`는 이스케이프하고 줄바꿈은 공백으로 바꿔요. 공고 링크가 여러 개면 첫 번째만 쓰고, 링크가 깨지지 않게 괄호는 `%28` `%29`로 바꿔요
- 마감 지난 공고는 기본으로 뺐고, 마감이 없는 공고는 `마감일 미정`, 연중 수시 공고는 `연중 수시`로 보여요

예시 (일부)

```json
{
  "student_id": "VS-0001",
  "count": 14,
  "scholarship_ids": ["EX-2026-025", "EX-2026-012", "..."],
  "markdown": "# 내 맞춤 장학금 후보\n\n기준일 2026-11-29 · 학생 VS-0001 (가상 학생 01)\n\n> 판정은 ...\n\n| 마감 | 장학금 | 판정 | 준비 서류 | 원문 |\n| --- | --- | --- | --- | --- |\n| D-12 (2026-12-11) | 문우림 제6기 장학생 선발 | 확인 전 (자동 판정 조건 모두 충족 · 직접 확인 1개) | 온라인 지원서 외 3 | [링크](https://snowe.sookmyung.ac.kr/bbs5/boards/notice/1207926) |\n..."
}
```

## /scraps · 관심 공고

학생이 공고를 관심 공고로 저장·조회·삭제해요 (응답 모델은 `app/routers/scraps.py`, `models.py`는 그대로). 학생은 다른 API처럼 `student_id` 쿼리로 구분해요 (가상 포털에는 토큰이 없어요).

| 메서드·경로 | 설명 | 응답 |
| --- | --- | --- |
| `GET /scraps?student_id=VS-0001` | 내 관심 공고, **최근 저장순** | `ScrapListResponse` |
| `PUT /scraps/{scholarship_id}?student_id=...` | 저장. 선택 본문 `{ "alert_enabled": true }`로 **마감 알림(D-7·D-1) 켜기** | `ScrapState` (`scraped: true`, `alert_enabled`) |
| `DELETE /scraps/{scholarship_id}?student_id=...` | 삭제 | `ScrapState` (`scraped: false`) |

- **DB가 필요해요.** `DATABASE_URL`이 없거나 시드가 실패해 파일로 동작하는 환경에서는 세 경로 모두 **503** `스크랩은 DB가 필요해요`를 돌려줘요. 스크랩 테이블은 서버를 다시 시작할 때의 시드가 지우지 않아서 저장한 내용이 남아요
- `GET` 응답 `items[]`: `scholarship_id`, `scraped_at`(저장 시각, `+09:00`), `item`. **`item`은 `/list`의 한 줄(`ListItem`: 판정·D-day·확인 항목)과 같은 모양**이라 "내 관심 공고" 화면을 한 번 호출로 그릴 수 있어요. 공고를 더 볼 수 없으면(승인 취소·삭제) `item`은 `null`이니 "더 이상 볼 수 없는 공고"로 표시하고 삭제할 수 있게 해 주세요. 같은 시각에 저장한 항목은 공고 id 순이에요
- **마감 알림 켜기(`alert_enabled`)**: 스크랩마다 있고 **기본은 꺼짐**이에요. `PUT`에 `{ "alert_enabled": true }`를 보내면 저장과 동시에 켜고, 이미 저장한 공고에 보내면 알림 설정만 바꿔요(저장 시각은 그대로). **본문이 없거나 `{}`이면 기존 값을 유지해요**(새로 저장하면 꺼짐). 삭제했다가 다시 저장하면 꺼짐으로 돌아가요. `GET`의 각 줄에도 `alert_enabled`가 있어요. 이 값은 **마감 알림에만** 쓰이고, 공고가 바뀌었다는 변경 알림(`/notifications`)은 이 설정과 상관없이 스크랩한 학생에게 가요
- **멱등**: 이미 저장한 공고에 `PUT`을 또 보내도 200이고 `scraped_at`은 처음 저장한 시각이에요. 저장하지 않은 공고에 `DELETE`를 보내도 200이에요. 공고가 사라진 뒤에도 `DELETE`로 뺄 수 있어요(`DELETE`는 공고 존재를 확인하지 않아요)
- 오류: 없는 학생 404(세 경로 모두), `PUT`에서 없는 공고 404, 공고 id 형식 오류(영문·숫자·`-`·`_`, 64자 이하) 422, `student_id`가 없으면 422
- 브라우저에서 부르려면 CORS가 `PUT`·`DELETE`를 허용해야 해서 `main.py`의 허용 메서드에 추가했어요

예시

```json
// GET /scraps?student_id=VS-0001
{
  "student_id": "VS-0001",
  "count": 2,
  "items": [
    { "scholarship_id": "EX-2026-012", "scraped_at": "2026-11-30T12:05:00+09:00", "item": { "scholarship_id": "EX-2026-012", "name": "...", "status": "needs_check", "dday": "D-12", "...": "..." } },
    { "scholarship_id": "IN-2026-004", "scraped_at": "2026-11-30T12:00:00+09:00", "item": null }
  ]
}

// PUT /scraps/EX-2026-012?student_id=VS-0001
{ "scholarship_id": "EX-2026-012", "scraped": true, "scraped_at": "2026-11-30T12:05:00+09:00" }
```

## /applications · 나의 장학금 (지원중·수혜 여부)

학생이 지원하기로 한 공고와 결과를 저장해요 (응답 모델은 `app/routers/applications.py`, `models.py`는 그대로, 테이블 `applications`는 시드가 지우지 않아요). 관심 공고(`/scraps`)와 **따로** 저장해요.

| 경로 | 하는 일 | 응답 |
| --- | --- | --- |
| `GET /applications?student_id=VS-0001` | 나의 장학금, 최근 지원순. 각 줄에 `/list`와 같은 `item` | `ApplicationListResponse` |
| `GET /applications/{scholarship_id}?student_id=...` | 한 공고의 지원 상태 (지원 안 했으면 `status: null`) | `ApplicationState` |
| `PUT /applications/{scholarship_id}?student_id=...` | 지원 시작 (`applying`, 마감 알림 켜짐). **관심 공고에 있던 공고는 관심 공고에서 빠져요** (`from_scrap: true`). 이미 있으면 그대로 | `ApplicationState` |
| `PATCH /applications/{scholarship_id}?student_id=...` | 본문 `{ "alert_enabled": false }` 또는 `{ "status": "awarded", "amount": 1500000 }` / `{ "status": "not_awarded" }` / `{ "status": "applying" }`(결과 되돌리기) | `ApplicationState` |
| `DELETE /applications/{scholarship_id}?student_id=...` | 지원 취소. 관심 공고에서 왔으면 **관심 공고로 되돌려요** (저장 시각·알림 설정 그대로) | `{ scholarship_id, status: null, restored_to_saved }` |

- `status`: `applying`(지원 준비 중) / `awarded`(수혜 확정) / `not_awarded`(선발되지 않음). `amount`는 `awarded`일 때만 저장 (원, 선택)
- 지원 준비 중인 공고도 **마감 알림(D-7·D-1)과 변경 알림** 대상이에요 (관심 공고와 같은 방식). 결과를 입력하면 알리지 않아요
- **수혜 여부 확인 알림** (`/notifications`의 `kind: "award_check"`): 지원 준비 중인 공고마다 한 번, 알림함을 열 때 만들어요
  - 공고에 `announce_at`(합격·수혜 발표일)이 있으면 **그다음 날**부터
  - 없으면 **마지막 마감(교내·재단 중 늦은 것) 뒤 30일**부터
  - 마감이 없거나 연중 수시 공고면 **지원 시작 뒤 30일**부터
  - `ask_from`(묻기 시작하는 날)과 `ask_due`(지금 물어볼 때인지)가 응답에 함께 와요. 결과를 입력하면 그 알림은 읽음으로 바뀌어요
- 수혜 확정은 관리자 수혜 학생 CSV(`/admin/scholarships/{id}/recipients.csv`)에 들어가요
- DB가 없으면 503

## /admin · 관리자 검수·수정

장학팀이 공고를 원문과 대조해 고치고 **승인한 것만 학생에게 보이게** 하는 API예요 (응답 모델은 `app/routers/admin.py`). 승인하면 학생 목록(`/list`)·상세(`/scholarships`)·`/judge`·`/dday`·`/export`·챗봇 상담 맥락에 **같은 값으로 바로** 반영돼요 (모두 같은 공고 저장소를 읽어요).

### 로그인과 보호
- `POST /admin/login` `{ "admin_id": "AD-0001", "password": "..." }` → `{ token, admin_id, name, expires_at }`. 이후 모든 `/admin/*` 요청에 `Authorization: Bearer <token>`을 보내요. 토큰은 12시간 뒤 만료돼요
- 서버 환경변수 `ADMIN_PASSWORD`가 있어야 켜져요 (없으면 로그인·관리자 API가 **503**). `ADMIN_ID`(기본 `AD-0001`), `ADMIN_SECRET`(토큰 서명 키, 없으면 `ADMIN_PASSWORD`)는 선택이에요. 아이디는 대소문자·앞뒤 공백을 무시해요
- 토큰이 없거나 틀리거나 만료되면 **401**. DB가 없는 환경은 **503** `관리자 기능은 DB가 필요해요`

### 경로
| 메서드·경로 | 설명 |
| --- | --- |
| `GET /admin/scholarships` | 검수 대기열: 모든 공고와 상태(`pending`·`approved`·`changed`·`needs_check`), 상태별 개수, 학생에게 보이는지(`visible_to_students`), 수정 중인 초안 여부, 마감이 모두 지났는지(`closed`). `period=open`(현재 진행)·`closed`(지난 마감)로 거를 수 있어요 |
| `GET /admin/scholarships/{id}` | `{ scholarship, record }`. `scholarship`은 **기본 공고**(수정 전 값), `record`는 검수 상태·승인본·수정본·작업 이력 |
| `PUT /admin/scholarships/{id}/draft` | 수정본 저장 (본문은 아래 `EditableFields`). 승인 전에는 학생에게 보이지 않아요. 바뀐 게 없으면 `changed: false` |
| `POST /admin/scholarships/{id}/approve` | `{ "note": "...", "fields": {…} }`(모두 선택). `fields`를 주면 저장하지 않은 수정본을 바로 반영하고 이력은 `approve` 한 건만 남아요. 없으면 수정본(없으면 지금의 승인본)을 승인해요 |
| `POST /admin/scholarships/{id}/flag` | `{ "note": "이유" }`(필수). 확인 필요로 표시: **학생 화면·판정·챗봇에서 숨겨요** |
| `POST /admin/scholarships/{id}/discard` | 수정본을 버려요. 변경됨이면 이전 승인본으로 돌아가요 |
| `DELETE /admin/scholarships/{id}` | 공고 삭제 (되돌릴 수 없음). 첨부파일·수정본·이력도 지워요. 학생에게 보이는 공고는 422 → 먼저 숨겨야 해요. 삭제한 id는 `deleted_scholarships`에 남아 시드로 다시 생기지 않고 새 공고에 다시 쓰지 않아요 |
| `POST /admin/extract` | **공고 자동 채우기** (multipart: `files`=공고 PDF·이미지·HWP·HWPX, `notice_text`=본문). 한글 파일은 텍스트·표·포함 이미지를 임시로 읽고 중간 파일은 저장하지 않아요. SNOWCHAT이 읽은 기본 정보·일정·자격 조건·제출 서류·받은 뒤 지킬 것을 돌려줘요. **저장하지 않아요.** 조건의 `check`가 `not_found`면 근거 문구를 원문에서 못 찾은 것(판정에 안 씀), `image`면 이미지라 대조하지 못한 것 |
| `POST /admin/extract/stream` | 위와 같은 요청을 진행 상황과 함께. 한 줄에 JSON 하나씩: `{"step"}`(`read`·`conditions`·`dates`·`body`·`post_award`) → 마지막에 `{"result"}` 또는 `{"error"}` |
| `POST /admin/scholarships` | **공고 직접 등록** (multipart: `payload`=`NewNotice` JSON, `files`=첨부파일 여러 개). `publish: true`면 바로 공개, `false`면 미검수. 하나라도 잘못되면 아무것도 저장하지 않고 422. id는 `IN-2026-901`처럼 900번대 |
| `POST /admin/scholarships/{id}/files` · `DELETE .../files/{file_id}` | 첨부파일 올리기·지우기. **승인 없이 바로** 학생 화면에 반영. PDF·이미지·한글·오피스·텍스트(.txt·.md·.csv)·ZIP, 파일당 10MB, 공고당 10개 |
| `GET /admin/scholarships/{id}/files/{이름}` | 첨부파일 열기 (숨긴 공고의 파일도 열려요) |
| `GET /admin/scholarships/{id}/recipients.csv` | 수혜 학생 CSV (이름·학번·금액·**출처**). 출처는 `포털`(포털 장학 이력) / `학생 입력`(나의 장학금의 수혜 확정, 학생 자기 신고) / `포털 (금액은 학생 입력)`. 학생의 `scholarship_history`에서 `scholarship_id`가 같은 이력만, id가 없으면 이름이 같은 이력만 (같은 이름의 공고가 둘 이상이면 제외). **학생이 나의 장학금(`/applications`)에서 수혜 확정을 입력한 것도 들어가요** (같은 학생은 한 줄, 금액은 포털 값 우선·없으면 학생이 적은 값). 인원은 공고 상세의 `recipient_count` |
| `GET /admin/contacts` | 메일 자동완성용 목록 (공고에서 쓴 메일) |

- 직접 등록한 공고·첨부파일은 DB에만 있고 **시드가 지우지 않아요**. 글로 적은 조건은 모두 "직접 확인"이고, 조건을 안 적으면 원문 확인 조건이 하나 들어가서 "지원 가능"으로 나오지 않아요

### 상태
- `pending` 미검수·`needs_check` 확인 필요 → **학생에게 숨김**. `approved` 승인·`changed` 승인 후 수정 중 → 학생에게 **승인본**이 보여요 (승인본이 없으면 기본 공고)
- 기록이 없는 공고는 기본 공고의 `review.status`로 정해요 (`approved` → 승인). 지금 31건은 모두 승인이에요
- 수정(`edit`) 후: 승인·변경됨이면 `changed`, **미검수(`pending`)와 확인 필요(`needs_check`)는 그대로**예요(숨긴 공고는 승인하기 전에는 수정만으로 다시 보이지 않아요). 승인하면 `approved`. 수정 취소는 `changed` → `approved`. `record.history`는 최근 것이 먼저이고 항목마다 `action`(`edit`·`approve`·`flag`·`discard`), `at`, `by`, `note`, `changes`(`key`·`label`·`before`·`after`)가 있어요
- 승인할 때 내용이 실제로 바뀌면 `changed_at`이 갱신돼요 (학생 화면 "변경됨" 배지용). `last_verified_at`은 승인 시각이에요

### 승인과 알림
- **승인할 때 학생에게 이미 보이던 공고(승인·변경됨)의 내용이 바뀌었으면**, 그 공고를 **스크랩한 학생**에게 알림이 만들어져요(`/notifications`). 바뀐 항목이 없는 승인, 확인 필요로 숨기는 것, 숨겨졌다가 다시 보이게 되는 승인에는 알림이 없어요
- 알림은 승인과 **같은 트랜잭션에 "알림 작업"을 저장**한 뒤 만들어요. 알림 만들기가 실패해도 **승인은 그대로**이고, 작업이 남아 서버가 시작할 때·학생이 알림함을 열 때·관리자가 목록을 볼 때 다시 시도해요. 5번 실패하면 `failed`가 돼요
- `GET /admin/scholarships` 조건 (대기열 화면용, 모두 선택): `state`(`pending`·`approved`·`changed`·`needs_check`, `draft`는 `pending`+`changed`), `source`(`internal`·`external`), `q`(공고 id·공고명 검색어, 대소문자 무시), `page`(1 이상)·`size`(1~100, 기본 20). 정렬은 미검수 → 변경됨 → 확인 필요 → 승인, 같으면 공고 id 순. 응답에 `total`·`page`·`size`·`total_pages`, `filtered_counts`(교내·교외·검색어 적용 후 상태별 개수)가 더해져요. **`page`를 주지 않으면 전체를 보내요** (관리자 프로필·미리보기 화면은 그대로 써요).
- `GET /admin/scholarships` 응답의 `notification_jobs`: `pending`(다시 시도 중)·`failed`(5번 실패). `failed`가 있으면 `POST /admin/notifications/retry`로 다시 시도해요 → `{ reset, done, failed, notifications, notification_jobs }`

### 마감 알림 관리 (메일 상태·테스트 발송)
| 메서드·경로 | 설명 |
| --- | --- |
| `GET /admin/alerts` | 메일 설정 여부(`provider`·`configured`·`api_key_set`·`from_set`, **키 값은 보여 주지 않아요**), 메일 상태별 개수(`pending`·`sent`·`failed`·`skipped`), 최근 20건 |
| `POST /admin/alerts/test-send` | **시연용 테스트 발송**. 본문 `{ "to": "team@example.com", "scholarship_id": "...", "stage": "d7"\|"d1", "student_name": "..." }`. 공고의 실제 마감으로 마감 알림 메일을 만들어 한 통 보내요(발송 기록은 남기지 않아요). 메일 설정이 없으면 보내지 않고 `status: "not_configured"`와 **문구 미리보기**(`subject`, `preview`)만 돌려줘요 |
| `POST /admin/alerts/run` | 하루 1회 작업을 지금 실행해요(시연용). `/internal/deadline-alerts/run`과 같아요 |

- `test-send` 응답: `{ status: "sent"\|"failed"\|"not_configured", provider, message_id, error, subject, preview }`. 메일 서비스가 거절하면 `failed`와 이유(`HTTP 403: …`, 받는 주소는 `<email>`로 지워요)를 돌려줘요

### EditableFields (수정 본문, 화면의 값과 같은 모양)
```json
{
  "name": "공고명", "organization": "기관", "amount": "", "quota": "",
  "recruit_start": "2026-11-20T09:00", "deadline_school": "", "deadline_foundation": "2026-12-11T23:59",
  "announce_at": "2026-12-18", "submit_url": "https://...",
  "contact_email": "", "contact_phone": "", "notice_text": "",
  "extra_notes": [{ "kind": "일정 변경", "text": "접수 기간이 12/20까지 연장됐어요" }],
  "post_award": [{ "kind": "leave", "title": "선발 후 1년 안에는 휴학할 수 없어요", "detail": "휴학하면 지원이 끊겨요." }],
  "conditions": ["학부", "2", "3", "2", "3.5"]
}
```
- 날짜·시간은 한국 시간 `YYYY-MM-DDTHH:mm`, 발표일은 `YYYY-MM-DD`, 비우면 값 없음
- `conditions`는 **조건 순서대로 기준값 글자**예요. 서버가 원래 값의 모양(숫자·예/아니요·목록·글자)에 맞춰 바꿔요: 숫자 조건에 "높음"을 적으면 422. 글자가 원래와 같으면 원래 값을 그대로 둬요. **조건을 더하거나 빼는 것과 원문 근거(`evidence`)·조건 종류의 수정은 지원하지 않아요** (조건 수가 다르면 422)
- `contact_email`·`contact_phone`·`extra_notes`(기타 확인 사항, `kind`: 일정 변경·제출처·연락처·제출 서류·기타)는 승인하면 **학생 화면과 AI 맥락 블록에 함께** 반영돼요: 상담은 `[공고 원문 주소]`(`source_url`의 첫 주소)·`[제출·문의처]`·`[제출 서류]`(서류별 발급처·발급 방법·주소, `data/issuers.json`)·`[기타 확인 사항]`·`[공고 본문]`(직접 등록한 공고만), 지원서 챗봇은 `[기타 확인 사항]`
- `post_award`(받은 뒤 지킬 것, `kind`: `duplicate`·`grade`·`leave`·`report`·`activity`)는 **학생 화면에만** 나와요. 판정과 챗봇 맥락에는 쓰지 않아요. 보내지 않으면 기본 공고 값을 그대로 둬요
- 값이 올바르지 않으면 **422**와 관리자에게 보여 줄 이유(`detail`)를 돌려주고 아무것도 저장하지 않아요. 제출처 링크는 `http(s)://`로 시작해야 해요

### 알아 둘 것
- **수정본은 서버 시작 때의 시드가 지우지 않아요.** 관리자가 고친 공고는 `data/`의 JSON을 고쳐도 바뀌지 않고 **승인본이 우선**해요. 수정하지 않은 공고는 지금처럼 JSON을 고쳐 main에 올리면 돼요
- 학생 쪽 읽기에서 DB 오류가 나면 서비스가 멈추지 않도록 기본 공고(파일)로 돌아가요. 이때는 관리자 승인 상태가 반영되지 않아요
- 기본 공고의 조건 수가 바뀌어 저장된 승인본을 적용할 수 없으면 그 공고는 기본 공고를 쓰고 로그를 남겨요
- 아직 없는 것: 검수 전(`draft` 파일) 공고의 목록 포함, 기간 연장·재공고 연결, 내부/외부 분류 필드 (모델 변경 필요)

## /notifications · 학생 알림함

관리자가 공고를 고쳐 승인하면 **그 공고를 스크랩한 학생**의 알림함에 변경 알림이 생겨요 (응답 모델은 `app/routers/notifications.py`, `models.py`는 그대로). 학생은 다른 API처럼 `student_id` 쿼리로 구분해요. **DB가 필요해요**(없으면 503). **마감 알림(D-7·D-1)도 이 알림함에 생겨요** (아래 "마감 알림"). 화면이 따로 계산하던 마감 알림은 서버 알림으로 대체해 주세요(둘 다 보이면 중복이에요).

| 메서드·경로 | 설명 |
| --- | --- |
| `GET /notifications?student_id=&unread_only=false&limit=50` | 내 알림함, **최근 것이 먼저**. `limit`은 1~100 (밖이면 422). 이때 지난번에 만들지 못한 알림이 있으면 다시 시도해요 |
| `POST /notifications/read` | 읽음 표시. 본문 `{ "student_id": "VS-0001", "ids": [3, 5] }` 또는 `{ "student_id": "VS-0001", "all": true }` → `{ "unread_count": 2 }` |

- `GET` 응답: `{ student_id, unread_count, items:[{ id, kind, scholarship_id, title, body, created_at, read_at, data }] }`. `title`·`body`는 **서버가 만든 문구 그대로** 보여 주면 돼요(`body`에는 줄바꿈이 있어요)
- `kind`: **변경 알림**은 아래 4종, **마감 알림**은 `deadline_d7`(마감 7일 이내)·`deadline_d1`(마감 1일 이내, 당일 포함)이에요. 변경 알림은 한 승인에 여러 변경이 섞이면 우선순위로 하나를 골라요
  - `deadline_shortened` 마감이 앞당겨짐 (가장 먼저) → `condition_changed` 지원 조건 변경 → `deadline_extended` 마감 연장(없던 마감이 생긴 경우 포함) → `info_changed` 그 밖(금액·선발 규모·발표일·제출처 등, 마감이 없어진 경우 포함)
- `data`: `kinds`(섞인 종류 전부), `changes`(최대 5개: `key`·`label`·`before`·`after`, 조건은 "현재 학년"처럼 조건 이름), `status_before`·`status_after`(판정 상태), `label_before`·`label_after`(판정 라벨), `status_changed`, `change_id`
  - **판정이 바뀐 학생**의 `body`에는 "내 판정: 확인 전 → 지원 불가"와 "판정은 바뀐 공고 내용을 기준으로 다시 계산했어요. 공고 원문을 확인해 주세요."가 들어가요. "지원 가능"을 단정하는 문구는 쓰지 않아요
- **같은 변경의 알림은 학생에게 한 번만** 가요(서버가 다시 시도해도 중복이 생기지 않아요). 알림은 **학생당 최근 100건**까지만 보관해요
- `POST /notifications/read`: `ids`와 `all`이 둘 다 비어 있으면 422. 이미 읽은 알림은 읽은 시각을 유지하고, **다른 학생의 알림 id는 무시해요**(여러 번 보내도 같은 결과)
- 없는 학생 404, `student_id`가 없으면 422

예시

```json
// GET /notifications?student_id=VS-0001
{
  "student_id": "VS-0001",
  "unread_count": 1,
  "items": [{
    "id": 7,
    "kind": "condition_changed",
    "scholarship_id": "EX-2026-025",
    "title": "지원 조건이 바뀌었어요 · 문우림 제6기 장학생 선발",
    "body": "현재 학년: 2 → 4\n내 판정: 확인 전 → 지원 불가\n판정은 바뀐 공고 내용을 기준으로 다시 계산했어요. 공고 원문을 확인해 주세요.",
    "created_at": "2026-12-01T10:20:00+09:00",
    "read_at": null,
    "data": { "kinds": ["condition_changed"], "status_changed": true, "status_before": "needs_check", "status_after": "ineligible", "...": "..." }
  }]
}
```

### 마감 알림 (D-7 · D-1)

스크랩마다 **마감 알림 켜기(`alert_enabled`, 기본 꺼짐)**를 켠 공고의 마감이 다가오면 알림함에 알림이 생기고, 학생 이메일이 있으면 메일도 가요.

- **대상**: 알림을 켠 관심 공고. 연중 수시 공고와 이미 마감한 공고는 제외해요. 마감은 **아직 지나지 않은 마감(교내·재단) 중 가장 빠른 것**이에요
- **단계**: 마감까지 **2~7일이면 `deadline_d7`**, **1일 이내(당일 포함)면 `deadline_d1`**. 같은 (학생, 공고, 마감일, 단계)에는 **한 번만** 알려요. 알림을 늦게 켜거나 호출이 며칠 빠져도 그 시점의 단계 알림이 한 번 가요. **관리자가 마감일을 고치면 새 마감이라 알림이 새로 가요**
- **알림함 알림**은 학생이 알림함(`GET /notifications`)을 열 때 만들어요(외부 서비스·호출 주기와 상관없어요). 제목 예: `D-7 마감이 다가와요 · 장학금 이름`, `내일 마감 · …`, `오늘 마감 · …`. `data`: `stage`, `deadline`, `deadline_kind`(`school`/`foundation`), `days_left`
- **메일**은 하루 1회 보호된 호출(`POST /internal/deadline-alerts/run`)로 보내요. 이메일이 없는 학생, 마감이 지난 알림, 메일 설정이 없는 환경에서는 보내지 않고, 실패하면 3번까지 다시 시도해요. 메일 문구에는 공고 원문 링크, 서비스에서 보기, "AI에게 물어보기"(`/chat`), **공고 원문 확인 안내**가 들어가고 지원 가능 여부를 단정하지 않아요 (문구는 `backend/app/services/mail_templates.py`, 🐰가 다듬을 수 있어요)
- 변경 알림은 `alert_enabled`와 상관없이 가고, **마감 알림만** 이 설정을 따라요

## /internal · 외부 스케줄러용 작업

| 메서드·경로 | 설명 |
| --- | --- |
| `POST /internal/deadline-alerts/run` | 알림을 켠 모든 관심 공고의 마감 알림을 만들고 대기 중인 메일을 보내요. 헤더 `X-Cron-Token`에 환경변수 `CRON_TOKEN` 값이 필요해요 |

- 응답: `{ "alerts_created": 2, "mail": { "sent": 1, "failed": 0, "skipped": 0, "not_configured": 0 }, "mail_configured": true }`. `mail.skipped`는 이번 발송 단계에서 건너뛴 것(마감이 지났거나 이메일을 잃은 경우)이고, 이메일이 없어 알림을 만들 때 이미 건너뛴 것은 세지 않아요. `not_configured`는 메일 설정이 없어 보내지 못하고 **대기 중인 수**예요
- 토큰이 없으면 401, `CRON_TOKEN` 환경변수가 없으면 503, DB가 없으면 503이에요
- **몇 번을 불러도 안전해요**: 같은 알림은 한 번만 만들고, 이미 보낸 메일은 다시 보내지 않아요. 하루 1회(예: 아침 9시) 외부 무료 서비스(cron-job.org 등)가 부르게 해요 (설정 방법은 `docs/deploy.md`)

## /profile/import · 포털 학생 정보 가져오기

포털이 주는 항목을 **SSA 학생 프로필로 바꿔 줘요** (계획서 C). 실제 학교 포털과는 연결할 수 없어서, 지금은 가상 포털이 같은 모양의 항목(`GET /mock-portal/students/{id}/record`)을 주고 실제 연동이 허용되면 같은 모양으로 들어온 값을 같은 함수가 바꿔요 (`backend/app/services/portal_import.py`, 모델은 `PortalRecord`).

`POST /profile/import`

```json
// 요청: 동의했을 때
{ "consent": true,
  "record": { "student_number": "VS-0001", "name": "가상 학생 01", "program": "학사",
              "college": "경상대학", "department": "경제학부", "grade": 2,
              "current_semester": 4, "completed_semesters": 3, "enrollment_status": "재학",
              "majors": ["경제학부"], "email": "s@sookmyung.ac.kr",
              "residence_address": "서울특별시 용산구 청파로47길 100",
              "gpa_prev": 3.8, "gpa_total": 3.7, "prev_semester_credits": 15, "current_semester_credits": 18,
              "volunteer_hours": 20, "scholarship_history": [], "expected_graduation": "2028-02" } }

// 응답
{ "mode": "personalized", "consented": true, "profile": { "...VirtualStudent..." },
  "not_provided": ["income_bracket", "nationality", "..."], "warnings": [] }

// 요청: 동의하지 않았을 때 (record가 없어도 돼요)
{ "consent": false }
// 응답: 아무것도 처리하지 않아요
{ "mode": "general", "consented": false, "profile": null, "not_provided": [], "warnings": [] }
```

**동의와 개인정보 원칙**
- **동의하지 않으면 기록을 처리하지 않아요.** `consent: false`면 `mode: "general"`(일반 검색만)과 `profile: null`로 답해요. 동의하지 않은 학생에게는 학생 맞춤 API(`/list`·`/judge` 등)를 쓰지 않는 것은 화면 흐름이에요
- **받지 않는 것**: 주민등록번호와 상세 주소는 요청에 들어 있으면 **422로 거절**해요(동의 여부와 상관없이). 정해진 항목 밖의 키도 거절해요
- **주소는 시·도와 시·군·구까지만 남겨요.** `서울특별시 성북구 삼선교로16길 20, 101동`은 `서울특별시 성북구`가 돼요(기존 가상 학생의 `residence_region` 관례). 시·도까지만 남길지는 팀 결정이에요(`REGION_PARTS` 상수 하나로 바꿔요)
- **이 API는 아무것도 저장하거나 기록(log)하지 않아요.** 변환한 결과만 돌려줘요. 그래서 가져온 프로필로 `/list`·`/judge`를 부르려면 별도 저장이 필요한데, 개인정보 정책이 정해지기 전이라 만들지 않았어요 (지금 시연은 서버에 있는 가상 학생을 `student_id`로 불러요)

**변환 규칙**
| 포털 항목 | 프로필 필드 | 비고 |
| --- | --- | --- |
| `student_number` | `student_id` | `VS-` 로 시작하면 `demo_only: true` |
| `name` | `display_name` | |
| `program` 학사/석사/박사/석박사통합 | `degree` 학부/대학원 | 비우면 학제를 모르는 것(`null`) |
| `grade` | `current_year` | |
| `college`, `department`, `current_semester`, `completed_semesters`, `enrollment_status`, `majors` | 같은 이름 | 프로필 규칙(단과대 목록, 학기 범위, 학적 값)에 안 맞으면 422와 이유 |
| `majors` | `academic_fields` | 학과 사전(`data/sookmyung_academics.json`)으로 계산. 사전에 없는 전공이 있으면 비우고 `warnings`에 알려요 |
| `department` | `program_length_years` | 약학부 6, 그 밖은 4 (기존 가상 학생 데이터와 같은 규칙) |
| `expected_graduation` (YYYY-MM) | `is_graduating_semester` | 이번 학기(1학기 3~8월, 2학기 9월~다음 해 2월) 안이면 `true`. 이미 지난 시기면 정하지 않고 `warnings` |
| `residence_address` | `residence_region` | 위 주소 원칙 |
| `email`, `gpa_prev`, `gpa_total`, `gpa_prev_43`, `gpa_total_43`, `prev_semester_credits`, `current_semester_credits`, `volunteer_hours`, `scholarship_history` | 같은 이름 | |
| (포털이 주지 않음) | `income_bracket`, `nationality`, `hometown_region`, `housing_type`, `special_status`, `employed`, `activities`, `admission_type` | **비워 두고 `not_provided`로 알려요** → 판정에서 "정보 부족"이 돼요 |

- 값이 프로필 규칙에 맞지 않으면 **422** `{ "detail": { "message": "...", "issues": [{ "field": "gpa_prev", "message": "..." }] } }`
- 동의했는데 `record`가 없으면 422
- **검증**: 가상 학생 13명 모두 "프로필 → 포털 항목 → 가져오기"를 거쳐 포털 항목에 해당하는 필드가 원래와 같아요 (학기 경계 4개 날짜에서 확인)

## /profile/consent · 개인정보 활용 동의 (최초 1회)

2차 멘토링 피드백 4-2. 로그인할 때마다 동의를 받지 않고, **계정별로 동의 기록이 없거나 약관 버전이 바뀌었을 때만** 동의 팝업을 보여 줘요.

- `GET /profile/consent?student_id=` → `{student_id, consented, consented_at, agreed_version, terms_version, purposes:[...], items:[...]}`. `consented`는 **지금 약관 버전**에 동의했는지예요. 이전 버전에만 동의했으면 `false`이고 `agreed_version`에 그 버전이 남아요
- `POST /profile/consent?student_id=` 본문 `{"agree": true}` → 같은 모양. 이미 동의했으면 처음 동의한 시각을 그대로 둬요. `agree: false`는 저장하지 않고 422
- 수집 목적(`purposes`): 맞춤 장학금 추천, 지원 편의, 외부 장학금 수혜 신고. 문구를 바꾸면 `services/consent.py`의 `TERMS_VERSION`을 올려요
- 없는 학생은 404
- **저장 위치**: `consents` 테이블. 시드는 서버를 시작할 때마다 `virtual_students`를 비우고 다시 넣으므로, 그 테이블에 두지 않고 시드가 지우지 않는 별도 테이블에 둬요. DB가 없는 환경에서는 서버 메모리에 두고 재시작하면 사라져요
- 화면(PortalLogin): **로그인을 누르면** 아이디·비밀번호를 확인(`/mock-portal/login`)한 뒤 `GET /profile/consent`로 그 계정의 동의 기록을 봐요. `consented`면 바로 들어가고, 아니면 **동의 팝업**을 띄워요. 내용을 끝까지 내려야 동의 체크를 할 수 있고, 동의하면 `POST`로 그 계정에 기록한 뒤 들어가요. 동의하지 않으면 로그인하지 않은 상태로 돌아가요(학생 정보를 불러오지 않음)
- 같은 기기·브라우저라도 계정마다 따로 동의를 받아요 (브라우저에는 동의 기록을 남기지 않음)

## /profile/edits · 포털 연동 항목은 읽기 전용, SSA 직접 입력 항목만 수정

학생이 포털 정보를 SSA에서 고치면 학교 포털 DB와 SSA DB가 어긋난다는 피드백(2차 멘토링)에 따라 항목을 나눠요.

| 묶음 | 항목 | 수정 |
| --- | --- | --- |
| 포털 연동 | 학적·성적(`degree`·`enrollment_status`·`current_year`·`current_semester`·`completed_semesters`·`college`·`department`·`majors`·`academic_fields`·`gpa_prev`·`gpa_total`·`gpa_prev_43`·`gpa_total_43`·`prev_semester_credits`·`current_semester_credits`·`is_graduating_semester`·`program_length_years`), `residence_region`, `volunteer_hours`, `scholarship_history`, `email` | **403** |
| SSA 직접 입력 | `income_bracket`, `nationality`, `hometown_region`, `housing_type`, `special_status`, `employed`, `activities`, `admission_type` (= `/profile/import`의 `not_provided`) | 가능 |
| 식별 | `student_id`, `display_name`, `scenario_description`, `demo_only` | **403** |

- `GET /profile/edits?student_id=` → `{student_id, portal_fields, ssa_fields, edited, updated_at, profile}`. `profile`은 포털 값 위에 직접 입력 값을 덮어 쓴, 판정에 쓰는 프로필이에요
- `PUT /profile/edits?student_id=` 본문 `{"changes": {"income_bracket": 3, "special_status": ["다자녀"]}}` → 같은 모양
  - 보내지 않은 항목은 그대로 두고, `null`·빈 문자열은 "미입력"으로 되돌려요. 문자열 앞뒤 공백과 목록의 빈 칸·중복은 지워요
  - 포털 연동·식별 항목이 **하나라도** 있으면 아무것도 저장하지 않고 **403** `{ "detail": { "message": "...", "issues": [{ "field": "gpa_prev", "message": "포털 연동 항목이에요" }] } }`. 화면에서 막는 것과 별개로 서버에서도 거절해요
  - 없는 항목이나 규칙에 맞지 않는 값(예: `income_bracket: 99`), 빈 `changes`는 422
- 저장한 값은 `profile_edits` 테이블(시드가 지우지 않음)에 두고, `/mock-portal/students/{id}`·`/list`·`/judge`·알림이 모두 이 값을 반영해요. 가상 포털이 주는 포털 항목(`/mock-portal/students/{id}/record`)에는 들어가지 않아요
- 범위 밖: 포털과의 갱신 시차·동기화 (2차 멘토링에서 지금 구현할 필요 없다고 정리)

## /profile/master-essay · /profile/experience-files · 프로필에 올려 두는 마스터 자소서·이력 자료

학생이 **프로필**에서 마스터 자소서와 이력 자료를 미리 써 두고 올려 두면, **공고의 지원서 작성 화면이 불러와 써요.** 공고에서 어떤 항목·자료·줄을 뺄지는 화면이 정해서 AI 요청에 실어 보내는 것으로 끝나고, 서버에 따로 저장하지 않아요. DB가 필요해서(`DATABASE_URL`) 없으면 모든 호출이 503이에요. 테이블(`master_essays`, `experience_files`)은 시드가 지우지 않아서 서버를 다시 시작해도 남아요. 학생은 다른 API와 같이 `student_id` 쿼리로 구분해요(인증 토큰이 없는 가상 포털이라 학번을 아는 사람은 읽을 수 있어요). 글 내용은 로그에 남기지 않아요. `models.py`는 바꾸지 않았어요.

### 마스터 자소서 (`data/master_essay_template.json`의 5개 항목, **모두 선택**)

| 항목 id | 제목 | 민감 |
| --- | --- | --- |
| `growth` | 성장 과정과 나의 강점·약점 | |
| `experience` | 학업 및 활동 경험 | |
| `economic` | 경제적 상황 | ✔ (화면에서 선택 작성임을 분명히) |
| `study_plan` | 학업 계획 | |
| `career` | 장래 목표와 진로 계획 | |

지원 동기·장학금 활용 방안은 공고마다 다시 써야 해서 마스터에 넣지 않아요(초안을 만들 때 마스터의 경험을 소재로 AI가 만들어요).

- `GET /profile/master-essay?student_id=` → `{student_id, common_guide, max_chars_per_item(2000), items:[{id, title, guide, sensitive, required(항상 false), used_for, text, updated_at}]}`. 틀의 항목 순서대로, 안 쓴 항목은 `text: ""`·`updated_at: null`
- `PUT /profile/master-essay/{item_id}?student_id=` 본문 `{"text": "..."}` (최대 2,000자). 저장하고 항목을 돌려줘요. **비우거나 공백뿐이면 그 항목이 지워져요.** 틀에 없는 id는 404

### 이력 자료 (파일을 저장하지 않고 정리된 텍스트만 저장, 학생당 5개까지, 하나당 4,000자)

- `GET /profile/experience-files?student_id=` → `{student_id, max_files(5), max_chars_per_file(4000), count, files:[{id, name, kind, text, chars, updated_at}]}` (올린 순서)
- `POST /profile/experience-files?student_id=` (`multipart/form-data`의 `file`) → 201, 항목 하나. 엑셀·CSV·마크다운·텍스트·워드·PDF를 `/feedback/experiences/convert`와 같은 규칙으로 `칸 | 칸` 줄로 바꿔 저장해요. 읽지 못하는 파일은 422(학생에게 보일 문장), 5개를 넘으면 409
- `POST /profile/experience-files/text?student_id=` 본문 `{"text": "...", "name": "선택"}` → 201. 직접 입력·붙여넣기를 같은 표 정리 규칙(마크다운 구분선·`<br>`·엑셀 셀 줄바꿈·빈 칸 `-`)으로 정리해 4,000자까지 저장해요. 붙여넣기 입력은 20,000자까지 받아요
- `PUT /profile/experience-files/{id}?student_id=` 본문 `{"name": "선택", "text": "선택"}` → 학생이 이름이나 글(개인정보 줄 지우기 등)을 고쳐요. 글은 비울 수 없어요(422), 자료를 없애려면 삭제. 본인 것이 아니면 404
- `DELETE /profile/experience-files/{id}?student_id=` → 204. 이미 없어도 같은 결과예요

**공고 화면이 쓰는 방법**: 작성 화면을 열 때 두 목록을 불러와 기본으로 모두 포함하고, 학생이 파일 단위·줄 단위로 뺄 수 있게 해요. 남은 이력 텍스트를 `/feedback/coach`의 `experiences`(최대 4,000자)로 보내요. 합쳐서 4,000자를 넘으면 화면이 알려 줘서 덜 중요한 자료를 빼게 해요. 마스터 자소서는 초안 작성(`/feedback/draft`)과 적합성 분석(`/feedback/fit`)이 쓰는 재료예요.

## /mock-portal

> 코드: `backend/app/routers/mock_portal.py`, `backend/app/services/mock_portal.py` · 데이터: `data/students/VS-0001~0013.json`

학교 포털 연동을 가정한 **시연용 가상 포털**이에요. 실제 포털이나 실제 학생 정보는 쓰지 않고, 저장소의 가상 학생 13명만 돌려줘요. 모든 학생 프로필에 `demo_only: true`가 들어 있어요.

| API | 하는 일 | 화면 |
| --- | --- | --- |
| `GET /mock-portal/students` | 가상 학생 13명 요약 목록 | 지금 화면에서는 쓰지 않아요 (학생 목록 확인용) |
| `POST /mock-portal/login` | 학생 아이디·비밀번호 확인 | 로그인 화면 |
| `GET /mock-portal/students/{student_id}` | 학생 1명의 전체 프로필 | 로그인 뒤 `StudentProvider`가 불러와 모든 화면이 함께 써요 (프로필 화면, 상단 학생 표시 등) |
| `GET /mock-portal/students/{student_id}/record` | 가상 포털이 주는 **포털 항목** (실제 포털과 같은 모양) | `/profile/import`에 그대로 넣을 수 있어요 (아래 "/profile/import") |

- 비밀번호는 13명 모두 같은 시연용 값이에요 (`mock_portal.py`의 `DEMO_PASSWORD`). 실제 인증이 아니라 시연 흐름을 보여 주기 위한 확인이에요.
- 로그인한 학생 아이디는 프론트가 브라우저 `localStorage`에 저장해요. 서버는 세션이나 토큰을 만들지 않고, 이후 `/list`, `/judge` 등에 `student_id`를 그대로 넘겨요.
- 판정은 프로필 원값으로 서버에서만 해요. 챗봇에는 판정에 쓴 값(`reasons[].actual`)만 넘어가요 (아래 「챗봇 입력 형식」).

### GET /mock-portal/students

`StudentSummary` 목록. 학생을 고를 때 필요한 요약 값만 담아요.

```json
[
  {
    "student_id": "VS-0001", "display_name": "가상 학생 01",
    "scenario_description": "자동 판정 조건을 가장 많이 충족하는 경제학부 2학년 학생 (지원 가능 대표)",
    "current_semester": 4, "completed_semesters": 3, "enrollment_status": "재학", "gpa_prev": 3.8
  },
  {
    "student_id": "VS-0002", "display_name": "가상 학생 02",
    "scenario_description": "학적·이수 학점·특수 자격 정보가 넘어오지 않은 화공생명공학부 학생 (확인 필요 대표)",
    "current_semester": null, "completed_semesters": null, "enrollment_status": null, "gpa_prev": 3.8
  }
]
```

포털에서 넘어오지 않은 값은 `null`이에요. 판정에서는 `null`이 "정보 없음"이라 해당 조건이 `missing`이 돼요.

### POST /mock-portal/login

요청 `MockPortalLoginRequest` → 응답 `MockPortalLoginResponse`

```json
{ "student_id": "VS-0001", "password": "<시연용 비밀번호>" }
```

```json
{ "student_id": "VS-0001", "authenticated": true }
```

### GET /mock-portal/students/{student_id}

`VirtualStudent` (`backend/app/models.py`). 판정에 쓰는 전체 프로필이에요.

```json
{
  "student_id": "VS-0001", "display_name": "가상 학생 01",
  "scenario_description": "자동 판정 조건을 가장 많이 충족하는 경제학부 2학년 학생 (지원 가능 대표)",
  "demo_only": true, "email": null,
  "degree": "학부", "enrollment_status": "재학", "current_year": 2, "current_semester": 4, "completed_semesters": 3,
  "college": "경상대학", "department": "경제학부", "majors": ["경제학부"], "academic_fields": ["인문"],
  "gpa_prev": 3.8, "gpa_total": 3.7, "prev_semester_credits": 15.0, "current_semester_credits": null, "is_graduating_semester": false,
  "admission_type": "신입", "program_length_years": 4, "income_bracket": 3, "scholarship_history": [],
  "nationality": "대한민국", "hometown_region": "서울특별시", "residence_region": "서울특별시", "housing_type": "자취",
  "special_status": ["기초생활수급", "다자녀"], "employed": false, "volunteer_hours": 20.0, "activities": ["교내 멘토링"]
}
```

- `special_status`, `activities` 같은 목록 값은 `[]`이면 "확인된 해당 없음", `null`이면 "정보 없음"이에요.
- **새 필드 (포털 정보 확대)**: `email`(마감 알림 메일을 받는 주소, 이메일 형식이 아니면 거절, 비어 있으면 메일을 보내지 않아요), `current_semester_credits`(이번 학기 수강 중인 학점, 0~40). 가상 학생 13명은 아직 두 값이 모두 `null`이라 **지금 판정 결과는 달라지지 않아요**. 공고 조건 `field`에도 `current_semester_credits`(이번 학기 수강 학점)를 쓸 수 있어요
- **학번 형식**: `student_id`는 `VS-0001`(가상), `RS-0001`(예약), **숫자 6~10자리 학번**을 받아요. 실제 학번은 학교가 포털 연동을 허용한 뒤에 쓰고, 지금 시연은 가상 학생만 써요
- 학생 13명의 시나리오와 판정 결과는 `eval/reports/judge_review.md`에 있어요.

### 오류

| HTTP | 언제 | `detail` |
| --- | --- | --- |
| 401 | 로그인: 없는 학생이거나 비밀번호가 틀림 | 가상 학생 아이디 또는 비밀번호가 올바르지 않습니다. |
| 404 | 프로필: 없는 학생 | 가상 학생을 찾을 수 없습니다. |
| 422 | 로그인: 아이디 형식이 틀리거나 비밀번호가 비어 있음 | (FastAPI 검증 오류) |
| 500 | `data/students`의 JSON이 모델과 맞지 않음 | 가상 학생 데이터가 올바르지 않습니다. |

## /chat/counsel · 챗봇 입력 형식

> 담당: ③ SNOWCHAT · 코드: `backend/app/routers/chat.py`, `backend/app/snowchat/messages.py` · 프롬프트: `studio/counsel/explain_agent.md`

`POST /chat/counsel` → SNOWCHAT 상담 챗봇(Studio 58345). 판정은 코드가 하고, 챗봇은 설명만 해요.

1. 프론트가 `{student_id, scholarship_id, question, history}`를 보내요.
2. 서버가 `/judge`·`/dday`와 같은 코드로 `JudgeResult`와 D-day를 **다시 계산해요**. 프론트가 보낸 판정은 받지 않아요.
3. `JudgeResult`를 아래 **맥락 블록**으로 바꿔서, 보내는 메시지 중 첫 user 메시지 앞에 붙여요.
4. 응답의 `status`, `label`, `missing_fields`, `reasons`는 `JudgeResult` 값 그대로예요. 챗봇이 판정을 바꿀 수 없어요.
5. 채팅에 적은 숫자로는 다시 판정하지 않아요. 평점 같은 포털 값은 포털 것 그대로 쓰고, 학생이 넣는 칸(소득구간 등)은 내 장학 프로필 「SSA에서 직접 입력하는 정보」에 저장해야 판정에 반영돼요.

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
  "label": "확인 전",
  "missing_fields": ["income_bracket"],
  "reasons": ["… JudgeResult.reasons와 같은 모양"],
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
| `[프로필에서 입력할 정보]` | `missing_fields` 중 학생이 프로필에 직접 넣는 칸(`NOT_PROVIDED_BY_PORTAL`)의 이름 | 포털 칸(평점·학적·학과 등)은 빠져 있어도 넣지 않아요. 그 조건은 `[확인할 조건]`에 "정보 부족"으로 남아요. 없으면 "없음" |
| `[공고 원문 주소]` | 공고 `source_url`의 첫 `http(s)://` 주소 | 없으면 줄을 빼요. 챗봇(테스트 web)이 웹 페이지 열람으로 여는 주소 |
| `[제출·문의처]` | `contact_email`·`contact_phone`이 있는지 | 값은 넣지 않고 화면 위치만 (가드레일이 맥락까지 가려서) |
| `[제출 서류]` | `documents[]`의 `name`, `required`, `issuer_id` → `data/issuers.json`의 `where`·`how`·`url` | 한 줄에 "이름 \| 필수·해당자만 \| 발급처 \| 발급 방법 \| 주소". 발급처 없는 서류는 "학생이 준비하는 서류(발급처 없음)", 발급처 DB에 없는 id는 "발급처 정보 없음". `how` 속 메일·전화는 가림 |
| `[기타 확인 사항]`·`[공고 본문]` | `extra_notes`, `notice_text`(3,000자까지) | 없으면 줄을 빼요 |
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
- `설명 …`: 직접 확인인데 학생 값이 있는 조건, 그리고 학생이 직접 확인한 조건(`checked_by_student`)(예외 조항이 있음, 값을 비교하지 못함, 프로필 정보만으로는 알 수 없음)에만 줄 끝에 판정 결과의 `message`를 붙여요. 예: `| 설명 전체 평점 3.3은 기준(3.5 이상)을 충족하지 못해요. 다만 예외 조항이 있어 직접 확인이 필요해요: …` 챗봇이 학생 값만 보고 미충족으로 말하지 않게 하려는 거예요
- `안내 …` / `버튼 「…」·「…」`: 줄마다 학생을 어디로 안내할지 서버가 정해서 붙여요. 정보 부족이면 `안내 프로필의 「SSA에서 직접 입력하는 정보」`(학생이 직접 입력하는 칸) 또는 `안내 프로필의 「포털 정보 가져오기」`(포털 칸), 직접 확인이면 `버튼 「충족해요」·「충족하지 않아요」`(제외 조건은 `「해당하지 않아요」·「해당해요」`)
- `[충족한 조건]`에서 학생이 직접 확인한 조건은 값 대신 `(학생 확인)`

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
[판정] 확인 전 (needs_check) — 충족 4 · 미충족 0 · 정보 부족 0 · 직접 확인 1 (전체 5)
[확인할 조건]
- 2026학년도 2학기(~2027.02.28)까지 제적 | 제외 | 직접 확인 | 기준 2026학년도 2학기(~2027.02.28)까지 제적 | 학생 값 없음 | 근거 "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시" (공고문 1쪽)
[충족한 조건] 학제(학부), 현재 학기(4), 학자금 지원구간(3), 학적(재학)
[프로필에서 입력할 정보] 없음
```

VS-0007 × IN-2026-004 · 확인 필요 (학자금 지원구간 정보 없음, 제적 여부는 직접 확인)

```
[장학금] [장학] DR. BEN KIM 장학생 모집 (~11/17) (IN-2026-004) · 교내 마감 마감 (2026-11-17 23:59:00+09:00)
[판정] 확인 전 (needs_check) — 충족 3 · 미충족 0 · 정보 부족 1 · 직접 확인 1 (전체 5)
[확인할 조건]
- 학자금 지원구간 | 필수 | 정보 부족 | 기준 3 이하 | 학생 값 없음 | 근거 "학자금 지원구간 : 차상위계층 혹은 1~3구간 (2026학년도 2학기 기준)" (공고문 1쪽)
- 2026학년도 2학기(~2027.02.28)까지 제적 | 제외 | 직접 확인 | 기준 2026학년도 2학기(~2027.02.28)까지 제적 | 학생 값 없음 | 근거 "장학금규정 제10조 장학금 지급제한에 의거하여 2026학년도 2학기(~2027.02.28)까지 휴학, 제적시" (공고문 1쪽)
[충족한 조건] 학제(학부), 현재 학기(4), 학적(재학)
[프로필에서 입력할 정보] 학자금 지원구간
```

VS-0012 × EX-2026-017 · 미충족 (휴학 중)

```
[장학금] 2027년도 제2기 장학생 모집 공고 (EX-2026-017) · 재단 마감 마감 (2026-11-13 23:59:00+09:00)
[판정] 지원 불가 (ineligible) — 충족 0 · 미충족 1 · 정보 부족 0 · 직접 확인 1 (전체 2)
[확인할 조건]
- 학적 | 필수 | 미충족 | 기준 재학 | 학생 휴학 | 근거 "엔지니어링 및 에너지 분야 관련 학과 재학생" (공고문 1쪽)
- 엔지니어링 및 에너지 분야 관련 학과 | 필수 | 직접 확인 | 기준 엔지니어링 및 에너지 분야 관련 학과 | 학생 값 없음 | 근거 "엔지니어링 및 에너지 분야 관련 학과 재학생" (공고문 1쪽)
[충족한 조건] 없음
[프로필에서 입력할 정보] 없음
```

### 대화가 이어질 때

- 서버는 최근 6개만 보내요. 맨 앞이 assistant면 user가 나올 때까지 버려요.
- 맥락 블록은 매 호출 다시 만들고, 첫 user 메시지 앞에 **한 번만** 붙여요. 그다음 메시지는 학생 질문만 보내요.
- 학생이 빠진 값을 말해도("3구간이에요") 판정은 그대로예요. 챗봇은 "3구간이 맞다면 학자금 지원구간 기준은 충족해요. 내 장학 프로필 「SSA에서 직접 입력하는 정보」에 입력하면 판정에 반영돼요"처럼 조건부로 설명하고 프로필로 안내해요. 평점 같은 포털 값은 묻지 않아요.

VS-0007 두 번째 질문 때 SNOWCHAT에 보내는 `messages`

```json
[
  { "role": "user", "content": "[장학금] … (위 VS-0007 블록) …\n[프로필에서 입력할 정보] 학자금 지원구간\n\n[학생 질문] 지원할 수 있어요?" },
  { "role": "assistant", "content": "… 학자금 지원구간을 프로필에 입력하면 판정에 반영돼요." },
  { "role": "user", "content": "3구간이면요?" }
]
```

### 환경변수

| 이름 | 기본값 | 설명 |
| --- | --- | --- |
| `SNOWCHAT_API_KEY` | 없음 (필수) | 없으면 503 |
| `SNOWCHAT_BASE_URL` | `https://factchat-cloud.mindlogic.ai/v1/gateway` | |
| `SNOWCHAT_COUNSEL_CHATBOT_ID` | `58345` | 비어 있으면 기본값 |
| `SNOWCHAT_LIST_CHATBOT_ID` | 없음 | 목록 상담 챗봇(59859). 없으면 `/chat/overview`가 503 |
| `SNOWCHAT_TIMEOUT_SECONDS` | `30` | |
| `SSA_LLM_LOG_PATH` | 없음 | 지정하면 크레딧 로그를 이 파일에도 한 줄씩 남겨요 (질문·답변 본문은 남기지 않음) |

## /chat/overview · 목록 상담 (맞춤 목록·캘린더의 챗봇 버튼)

> 담당: ③ SNOWCHAT · 코드: `backend/app/routers/chat.py`, `backend/app/snowchat/messages.py`(`build_overview_context`) · 프롬프트: `studio/counsel/overview_agent.md`

`POST /chat/overview` → SNOWCHAT 목록 상담 챗봇(Studio 59859). 내 장학금 전체를 두고 무엇부터 준비할지, 마감이 언제인지 답해요. 판정·정렬·마감 임박·준비 칸은 코드가 계산하고 챗봇은 설명만 해요.

요청

```json
{
  "student_id": "VS-0008",
  "question": "이번 주에 뭐부터 준비하면 돼요?",
  "history": [],
  "entry": "list"
}
```

- `entry`: `list`(맞춤 목록) / `calendar`(캘린더). 맥락 블록 `[상담 범위]`가 바뀌어요.
- `question`·`history` 제한과 오류(400·422·429·502·503·504)는 `/chat/counsel`과 같아요. `SNOWCHAT_LIST_CHATBOT_ID`가 없으면 503이에요.

응답

```json
{
  "request_id": "3f9c1a2b7d4e",
  "answer": "…",
  "counts": { "eligible": 0, "needs_check": 20, "ineligible": 8 },
  "profile_fields": [],
  "credits": 6.0,
  "elapsed_ms": 5200
}
```

- `counts`: 마감 전 공고의 판정별 개수예요. 맥락 블록 `[내 판정 요약]`과 같아요.
- `profile_fields`: 마감 전 「확인 전」 공고에서 비어 있는 **프로필 직접 입력 칸**의 이름이에요(많은 순, 예: `["학자금 지원구간"]`). 맥락 블록 `[프로필에서 입력할 정보]`와 같아요. 패널은 이 값이 있으면 프로필로 가는 링크를 보여 줘요.
- `check_suggestions`: 확인 버튼. 챗봇이 답 끝에 `[확인 버튼 공고ID 번호]`를 붙이면(번호는 맥락 `[장학금 목록]`의 `직접 확인 n`) 서버가 그 공고가 목록에 확인 전으로 있는지, 그 번호가 실제 직접 확인 조건인지 확인해서 `[{scholarship_id, name, text, type, keys}]`로 내려줘요. 표시는 `answer`에서 지워요. 번호가 없거나 틀리면 그 공고의 직접 확인 조건을 모두(최대 5개), 지어낸 공고 ID는 버려요. 한 문장에서 나온 조건이 둘 이상이면 버튼 하나에 `keys`가 여럿이라, 누르면 키마다 `PUT /judge/checks`를 보내요.
  - 대상은 포털이 주지 않는 칸(`NOT_PROVIDED_BY_PORTAL`: 소득구간·국적·출신 지역·주거 형태·특수 자격·재직 여부·활동·입학 유형)뿐이에요. 평점·학적 같은 포털 칸은 비어 있어도 넣지 않아요. 챗봇이 묻지 않고, 학생은 포털에서 고쳐요.
  - 채팅에 적은 값으로는 다시 판정하지 않아요. 학생이 프로필에 저장하면(`PUT /profile/edits`) 다음 요청부터 판정에 반영돼요.
- 목록은 `/list`와 같은 추천순 전체(`build_list`, 페이지로 자르지 않음)로 만들어요.

## /feedback · 지원서 소재 찾기·초안 점검

> 담당: ③ SNOWCHAT · 코드: `backend/app/routers/feedback.py`, `backend/app/snowchat/messages.py` (`build_application_context`) · 프롬프트: `studio/feedback/coach_agent.md`, `studio/feedback/feedback_agent.md`

입력은 붙여넣기만 받아요(파일 업로드 없음). 초안과 대화는 저장하지 않고, 로그에는 글자 수만 남겨요. 마스킹은 두 챗봇의 Studio 가드레일 노드가 해요.

### 맥락 블록 (두 챗봇 공통, 공고 JSON에서 만듦)

```txt
[장학금] 공고명 (ID) · 교내 마감 D-n (...) · 재단 마감 D-n (...)
[장학 취지] purpose 또는 없음
[평가 요소]
1. 평가 요소 (배점 n%)
[문항]
- 문항 제목 | "문항 원문" | 분량 ...
[작성 규칙] 글쓰기 관련 writing_rules만 / 로 이음, 없으면 없음
[AI 활용 규정] ai_policy 또는 없음
```

평가 요소는 배점 있는 `application.evaluation` → `evaluation_points` → 배점 없는 `application.evaluation`(전형 단계) 순서로 골라요. 화면(`Prepare/index.tsx` `feedbackCriteria`)도 같은 규칙이에요.

### POST /feedback/review (초안 점검)

요청 `{scholarship_id, essay_index?, draft}`. `essay_index`를 비우면 첫 문항, 문항이 없는 공고는 문항 없이 점검해요. 초안은 30자 이상, 6,000자 이하.

서버가 맥락 블록 뒤에 `[글자 수] 공백 포함 n자 · 공백 제외 n자 · 분량 ... (넘침/모자람/맞음)`과 `[초안]`을 붙여 점검 챗봇을 불러요. 챗봇은 텍스트 출력으로 JSON을 돌려줘요(Studio 스키마 필드에 object 타입이 없어서). 응답 JSON은 서버가 검증해요.
- 공고에 없는 평가 요소는 버리고, 빠진 요소는 `판단 어려움`으로 채워요(공고 순서).
- 평가 요소는 공고 전체의 목록이라 문항마다 다르게 적용되지 않아요. 챗봇이 이 문항이 묻는 것과 관계없다고 본 요소는 `해당 없음`으로 돌려주고, 서버는 그대로 둬요.
- `판단 어려움`인 요소 중 이름에 성적·학점·소득·가계·수상·자격증·어학 등이 들어가면 `서류로 평가`, 면접·인터뷰·구술이 들어가면 `면접으로 평가`로 코드가 바꿔요(조언이 비어 있으면 기본 안내를 넣어요). 챗봇이 `충족`·`보완 필요`로 본 요소는 바꾸지 않아요.
- `evidence`가 초안에 그대로 없으면 `null`로 바꿔요(지어낸 인용 차단).
- JSON을 읽을 수 없으면 502.

응답 `{request_id, scholarship_id, essay_index, count{chars_with_spaces, chars_without_spaces, bytes_cp949, limit, limit_source, limit_unit, limit_status}, summary, question_fit{status, advice} | null, question_summary(문항 요구를 줄인 이름, 20자 안팎) | null, criteria[{criterion, status(충족/보완 필요/판단 어려움/해당 없음/서류로 평가/면접으로 평가), evidence, advice}], vague[], length_fix | null, plan_check[], cross_check[], credits, elapsed_ms}`

#### v2 (2026-11-29): 구체화 질문 · 분량 맞추기 · 구성 점검 · 여러 문항

요청에 선택 필드 세 개가 늘었어요: `limit_override`(공고에 분량이 없을 때 학생이 양식에서 보고 넣은 분량, 예 `1,000자 이내`, `2000byte`), `plan`(소재 찾기에서 받은 소재 메모·글의 구성), `other_answers[{essay_index, draft}]`(같은 공고 다른 문항 초안).

- **글자 수는 전부 코드가 세요** (`services/text_count.py`). 세기 전에 NFC 정규화(맥에서 복사한 분리 자모 방지), 바이트는 CP949(한글 2바이트) 기준이에요. 공고 분량이 있으면 그걸 쓰고, 없을 때만 `limit_override`를 써요.
- 서버가 초안을 문장으로 나눠 `[문장 목록]`(번호, 글자 수)으로 보내고, 챗봇은 문장을 **번호로만** 골라요. 서버가 번호를 초안 원문 문장으로 바꿔요. 없는 번호는 버려요.
- `vague[{sentence, chars, question}]`: 막연한 문장(최대 3개)과 구체화 질문.
- `length_fix{status(over/under), current, target, unit, trim[{sentence, chars, reason}], after_trim, after_trim_status, expand[{target, advice}]}`: 넘치면 줄일 후보 문장과 **뺀 뒤 길이(코드 계산)**, 모자라면 더 보여 줄 평가 요소. 분량이 맞거나 없으면 `null`.
- `plan_check[{step, status(있음/약함/없음), advice}]`: `plan`을 보냈을 때만.
- 공고 상세 `application.essays[]`에는 `summary`(문항 요구를 평가 요소 이름처럼 줄인 명사구, 조건은 빼지 않음)가 있어요. 화면은 점검 전에도 이 값을 「이 문항의 평가 요소」 첫 항목으로 보여 주고, 없으면 점검 응답의 `question_summary`, 그것도 없으면 원문 첫 문장을 줄여 보여 줘요. 관리자가 문항 원문을 고치면 요약은 비워져요
- `cross_check[{type(중복/불일치/빠짐), essays, detail}]`: `other_answers`가 있을 때만. `essays`는 지금 문항과 보낸 문항 번호만 남겨요.

### POST /feedback/coach (소재 찾기 대화)

요청 `{scholarship_id, scope("essay"|"all", 기본 essay), essay_index?, carry_over?, other_materials?(이미 다른 문항에 나눈 소재, 최대 3,000자 — 코치 맥락의 `[다른 문항 소재]`로 들어가 같은 경험을 겹쳐 고르지 않게 해요), message(최대 3,000자, 문단 쓰기 단계의 문단 포함), history, experiences?}`. `/chat/counsel`처럼 첫 학생 메시지 앞에만 맥락 블록을 붙이고, 이전 대화는 최근 30개까지 보내요(질문 7개 + 정리 + 문단 쓰기 단계). 화면의 시작 버튼은 `"소재 찾기를 시작할게요."`를 보내요.

`scope`가 `all`이면 지원서 전체 범위예요. 맥락 블록에 모든 문항이 `- 문항 n | 제목 | "원문"`으로 들어가고, 코치는 정리 단계에서 「소재 배분」(문항 번호별 소재, 같은 소재를 두 문항에 나누지 않음)을 만들어요. 작성 화면이 배분표를 문항별로 잘라 각 문항의 `carry_over`(최대 2,000자)로 보내면, 문항 범위 코치가 맥락 블록 끝 `[이전 정리]`로 받아 이어서 좁히기부터 시작해요. 맥락 블록에는 `[범위] 지원서 전체 (문항 n개)` 또는 `[범위] 문항 하나`가 붙어요.

`experiences`는 학생이 붙여 넣은 경험 목록이에요(엑셀·시트 복사 또는 텍스트 나열, 최대 4,000자, 저장하지 않음). 서버는 대화를 저장하지 않으니 화면이 **매 요청에 같이** 보내요. 서버가 표를 `칸 | 칸 | 칸` 한 줄로 정리하고(엑셀·시트 복사 탭 표, 마크다운 표의 구분선 줄·바깥 `|`·`<br>` 제거, 엑셀 셀 안 줄바꿈 합침, 빈 칸은 `-`로 남겨 열 위치 유지) 빈 줄을 지워 맥락 블록 끝에 `[경험 목록]`으로 붙여요(없으면 `[경험 목록] 없음`). 목록이 있으면 코치가 첫 답에서 목록 줄을 그대로 인용해 2~3개를 추천해요. 정리 단계에서는 소재 메모 뒤에 「글의 구성 제안」(단계 이름: 쓸 소재 → 보여 줄 것)을 붙여요.

응답 `{request_id, answer, credits, elapsed_ms}`

**작성 도우미 챗봇 연결(점검 → 보완 질문 → 초안 반영).** `SNOWCHAT_COACH_CHATBOT_ID`를 `SNOWCHAT_DRAFT_CHATBOT_ID`와 같은 값으로 두면 소재 찾기 요청이 「작성 도우미」 챗봇(분류 → 소재 코치 / 초안 / 범위 밖)으로 가요. 이때만 다음이 켜져요(둘이 다르면 옛 코치 챗봇 그대로이고 아래 기능은 없어요). 서버는 점검 결과나 소재를 **저장하지 않으니** 화면이 들고 있다가 요청마다 실어 보내요.
- 머리 줄 3개(`[요청 종류]`·`[직전 역할]`·`[현재 초안 유무]`)가 첫 메시지와 지금 요청 메시지 맨 위에 붙어요. 요청 종류는 소재 대화 / 보완 질문, 직전 역할은 앞 턴이 있으면 소재 찾기예요. 학생 글 속 같은 모양의 줄은 학생 글로 취급돼요. 초안 챗봇이 있는 계정의 키(`SNOWCHAT_DRAFT_API_KEY`가 있으면 그 키)로 불러요.
- **보완 질문**: 요청에 `weak_criteria`(점검 응답의 `criteria` 항목 `{criterion, status, advice}`의 목록, 최대 12개)를 주면 코치가 점검에서 약하다고 나온 요소를 채울 학생의 경험을 묻는 대화가 돼요. 보완 필요·판단 어려움인 요소만 `[보완할 요소]`로 가고(충족·해당 없음·서류로 평가·면접으로 평가는 서버가 뺌), 빈 목록이면 「없음」이에요.  문항 하나(`scope` essay)에서만 쓸 수 있어요(`all`이면 422). 작성 도우미 챗봇이 연결되지 않았으면 챗봇을 부르지 않고 503.
- **학생이 직접 고친 초안 읽기**: `current_draft`(편집기의 지금 글, 최대 6,000자)를 **요청마다 최신 글로 같이** 보내세요(보완 질문이 아니어도 돼요). 서버는 이 글을 지금 요청 메시지에 `[현재 초안]` 블록으로 붙이고(대화 첫 메시지에는 붙이지 않아요. 그 뒤에 고치면 낡은 글이 되기 때문), 머리 줄 `[현재 초안 유무]`도 맞춰요. 코치는 이미 쓴 내용을 다시 묻지 않고, 글에서 얇은 경험을 짚어 묻고, 학생이 바꾼 글을 기준으로 이어 가요. 작성 도우미 챗봇이 연결되지 않았으면 글은 전달되지 않아요.
- 코치가 대화를 정리하면 답 끝에 「소재 보완」 줄(`- 문항 N (제목): 요약 → 평가 요소 이름`)이 와요. 화면은 이 줄을 모아 두었다가 `/feedback/draft`의 `extra_materials`로 보내요.

### POST /feedback/draft (지원서 초안 작성)

> 챗봇: 별도의 「SSA 지원서 초안」(`SNOWCHAT_DRAFT_CHATBOT_ID`, 프롬프트 `studio/feedback/draft_agent.md`). 점검·코치 챗봇의 "대필 금지"는 그대로예요.

마스터 자소서와 경험 목록을 재료로 **문항 하나**의 초안을 써서, 학생이 읽고 고쳐 쓰게 해요.

요청 `{scholarship_id, essay_index?, student_id?, exclude_items?, experiences?, memo?, limit_override?}`
- `essay_index`: 비우면 첫 문항. 문항을 찾지 못한 공고는 422.
- `student_id`: 주면 프로필의 마스터 자소서를 서버가 DB에서 읽어요(쓴 항목만 틀 순서대로). 안 주거나 DB가 꺼진 환경이면 경험 목록만 써요.
- `exclude_items`: 이 공고에서 뺄 마스터 항목 id(`growth`, `experience`, `economic`, `study_plan`, `career`). 뺀 항목은 AI에 보내지 않아요.
- `experiences`: 화면이 합친 경험 목록(프로필 이력 중 뺀 것 제외 + 이 공고에서 더한 경험, 최대 4,000자). `/feedback/coach`와 같은 정리 규칙.
- `memo`(최대 300자): 강조할 점. `limit_override`: 공고에 분량이 없을 때 학생이 넣은 분량(공고 분량이 먼저).

서버가 하는 일:
- **AI 활용 규정(`application.ai_policy`)이 있는 공고는 챗봇을 부르지 않고** `blocked: true`와 `reason`을 돌려줘요(200). 챗봇이 `blocked`를 돌려줘도 같아요.
- 마스터 자소서와 경험 목록이 모두 비면(뺀 뒤 포함) 422. 학생이 쓴 내용만 재료로 쓰기 때문에 챗봇을 부르지 않아요.
- 챗봇이 문단마다 돌려준 근거 `quote`가 재료에 **한 글자도 안 바뀐 채 있는지** 다시 확인해요(공백·줄바꿈 차이는 무시, 4자 미만은 근거로 안 침). 없는 근거는 지우고, 출처(`from`)가 틀려도 다른 재료에 있으면 맞는 출처로 고쳐요.
- 문단 `status`: `ok` / `no_source`(확인된 근거가 하나도 없음) / `check_numbers`(글 속 숫자가 근거에 없음, `unverified_numbers`에 숫자). 숫자는 통째로 비교해요(지어낸 5가 근거의 2025 안에 있다고 통과시키지 않음).
- **글자 수는 코드가 세요.** 분량(공고 또는 `limit_override`)을 벗어나면 `[분량 조정] 지난 초안 n자: m자 넘침/모자람`을 붙여 **한 번만** 다시 쓰게 해요. 다시 쓴 것이 더 나빠지거나 읽을 수 없으면 처음 초안을 쓰고, 그래도 안 맞으면 `length_note`에 숫자와 함께 안내해요. 크레딧·시간은 두 호출을 합쳐요.
- `extra_materials`(최대 2,000자): 점검 뒤 보완 질문에서 학생이 새로 말한 소재(코치의 「소재 보완」 줄). 챗봇에는 `[추가 소재]` 블록으로 가고, 줄의 요약은 소재 찾기 대화처럼 근거(`source: plan`)로 쓸 수 있어요. `current_draft`와 같이 주면 `revision`을 비워도 「보완한 소재를 반영해 주세요」로 그 글의 해당 부분만 고치고(요청 종류 초안 수정), 글이 없으면 처음 초안에 반영해요.
- 초안과 재료는 저장하지 않고, 로그에는 글자 수와 크레딧만 남겨요.
- **챗봇 요청 맨 위에 머리 줄 3개**를 붙여요(`/feedback/draft`, `/feedback/fit`): `[요청 종류]`(초안 만들기 / 초안 수정 / 적합성 분석), `[직전 역할] 없음`, `[현재 초안 유무]`. 챗봇 워크플로의 분류 노드가 학생 메모·재료 글이 아니라 이 줄만 보고 분기하게 하려는 거예요(`studio/workspace/classify.md`). 분량 재시도 요청에도 같은 줄이 붙어요. 요청·응답 형식은 그대로예요.

응답 `{request_id, scholarship_id, essay_index, blocked, reason, text, paragraphs[{text, shows, sources[{source, label, quote}], status, unverified_numbers}], unfilled[{topic, ask}], count{...}, length_note, retried, notice, credits, elapsed_ms}`
- `text`는 문단을 빈 줄로 이은 초안, `unfilled`는 재료에 없어서 쓰지 못한 부분(학생이 채울 방향). `notice`("AI가 쓴 초안이에요. 직접 읽고 고쳐서 쓰세요…")는 화면에 항상 함께 보여 주세요.
- 화면은 `status`가 `no_source`·`check_numbers`인 문단에 "근거를 확인해 주세요" 표시를 붙이는 것을 권해요.
- 오류: 404 없는 공고/학생, 422 문항 없음·없는 문항 번호·재료 없음, 503 챗봇 ID 미설정(`SNOWCHAT_DRAFT_CHATBOT_ID`)·크레딧 소진·점검 중, 502 응답을 읽지 못함(가드레일 Fail 고정 응답 포함), 400·429·504는 `/chat/counsel`과 같아요.

### POST /feedback/chat (한 창 대화: 소재 찾기 + 초안 반영)

학생이 일반 AI 채팅처럼 경험을 이야기하면 코치가 묻고, 학생이 "반영할까요?"에 동의하거나 "그 경험도 넣어 줘"·"둘째 문단 줄여 줘"처럼 말하면 그 자리에서 초안이 고쳐져요. 작성 도우미 챗봇이 연결돼 있을 때만 써요(아니면 503). 문항 하나(`scope: "essay"`)에서만 써요.

- 요청: `/feedback/coach`와 같고(`message`, `history`, `experiences`, `carry_over`, `current_draft` …) 초안에 필요한 `student_id`, `exclude_items`, `limit_override`, `other_drafts`를 더해요. **`current_draft`는 요청마다 편집기의 최신 글**(학생이 직접 고친 글 포함)로 보내세요.
- 의도는 코치(LLM)가 자연어로 정해요. 서버는 키워드로 맞히지 않고, 코치가 매 답 첫 줄에 쓰는 판단 줄 `[판단] 질문|반영|수정`만 읽어요(초안이 있을 때). 반영이면 그 아래 요약 1~3줄(학생이 대화에서 한 말), 수정이면 학생 요청 한 줄이 따라와요. 옛 방식(답 끝의 `[초안 반영]`·`[초안 수정]` 블록)도 받아 줘요. 학생이 쓴 메시지 속 같은 줄은 신호로 안 읽어요.
- 신호가 있고 `current_draft`가 있으면 서버가 `/feedback/draft`를 이어 불러요. 반영은 `extra_materials`로, 수정은 `revision`으로 넘겨요(초안 규칙·근거 검사·분량 재시도는 그대로).
- 응답: `answer`(학생에게 보일 글, 신호 줄은 뺌), `action`(`reflect`/`revise`/없음), `draft`(`/feedback/draft` 응답과 같은 모양, 화면은 편집기 글을 이것으로 교체), `draft_error`(초안 단계 실패 이유. 이때도 `answer`는 그대로 써요), `credits`(코치+초안 합계), `elapsed_ms`.
- `current_draft`가 없으면 신호는 무시하고 `answer`만 돌려줘요. 저장은 하지 않아요.
- 분류가 학생 말(예: 문장을 고쳐 달라는 말)을 초안 Agent로 보내 JSON이 돌아오면, 서버가 그 답을 버리고 학생 말을 `revision`으로 해서 초안 요청을 이어 불러요(`action: revise`). 고칠 초안이 없으면 안내문만 돌려주고, `/feedback/coach`도 JSON을 학생에게 보이지 않게 안내문으로 바꿔요.
- `/feedback/coach`도 같은 신호 줄은 학생에게 보이지 않게 빼고 답만 돌려줘요.

### POST /feedback/fit (평가 요소별 적합성 분석)

> 챗봇: 「SSA 지원서 초안」(`SNOWCHAT_DRAFT_CHATBOT_ID`, 초안과 같은 챗봇의 분석 모드). 프롬프트는 `studio/feedback/draft_agent.md` v1.1 이상이어야 해요(Studio에 v1.1을 게시하기 전에는 분석 대신 초안을 돌려줘 502가 나요).

내 자료(마스터 자소서·경험 목록)가 공고의 **평가 요소**마다 얼마나 받쳐 주는지 보여 줘요. 글을 쓰지 않고, 점수를 매기지도 않고, 합격 가능성을 말하지도 않아요. 초안을 쓰기 전에 어느 부분이 비었는지 볼 때 써요.

요청 `{scholarship_id, student_id?, exclude_items?, experiences?}` (`/feedback/draft`와 같은 재료 규칙. 문항 번호·메모·분량은 없어요)

서버가 하는 일:
- AI 활용 규정이 있는 공고는 챗봇을 부르지 않고 `blocked: true`(200). 재료가 모두 비면 422. 공고에 평가 요소가 없으면 422.
- **평가 요소의 이름·순서는 공고 데이터가 정해요.** 챗봇이 만든 요소는 버리고, 빠진 요소는 `unverified`("AI가 이 요소를 분석하지 않았어요")로 채워요. 챗봇이 쓴 이름이 조금 달라도(공백·괄호) 공고의 요소에 맞춰 줘요.
- 근거 `quote`가 재료에 그대로 있는지 확인해요(초안과 같은 규칙). 없는 근거는 지우고, **`enough`·`partial`인데 남은 근거가 없으면 `unverified`로 낮춰요.** 모르는 level 값도 `unverified`예요.
- 재료는 저장하지 않고, 로그에는 글자 수와 크레딧만 남겨요(`feature: feedback_fit`).

응답 `{request_id, scholarship_id, blocked, reason, criteria[{name, level, why, evidence[{source, label, quote}], ask}], overall, credits, elapsed_ms}`
- `level`: `enough`(충분) · `partial`(부분) · `lacking`(재료에서 확인되지 않음) · `unverified`(근거를 확인하지 못함). `lacking`은 능력이 없다는 뜻이 아니라 **적은 재료에 없다**는 뜻이니 화면 문구도 그렇게 써 주세요.
- `ask`는 보강하려면 학생에게 물을 질문 하나예요.
- 오류는 `/feedback/draft`와 같아요(404 없는 공고/학생, 422, 503, 502 …).

### POST /feedback/experiences/convert (경험 목록 파일 → 텍스트)

`multipart/form-data`의 `file` 하나. AI를 부르지 않고, 파일은 메모리에서만 읽고 저장하지 않아요. 표는 붙여넣기와 같은 규칙으로 `칸 | 칸` 줄이 되고(`.md`의 마크다운 표 포함), 결과는 화면의 경험 목록 입력칸에 채워지고, 학생이 개인정보 줄을 지운 뒤 `/feedback/coach`의 `experiences`로 보내요.

| 형식 | 변환 |
| --- | --- |
| `.xlsx` | 시트마다 한 행을 `칸 | 칸 | 칸` 한 줄로, 빈 행은 버림. 시트가 여러 개면 `[시트 이름]` 줄을 붙임 (openpyxl) |
| `.csv`, `.tsv` | 같은 방식. UTF-8, CP949 모두 읽음 |
| `.md`, `.txt` | 그대로 (노션 마크다운 표 포함) |
| `.docx` | 문단 + 표 행 (python-docx) |
| `.pdf` | 줄 단위 텍스트 (PyMuPDF). 스캔 이미지 PDF는 422 |

응답 `{text, truncated, kind}`. 4,000자를 넘으면 줄 경계에서 자르고 `truncated: true`. 2MB 초과, `.xls`, 지원하지 않는 형식, 빈 파일, 열 수 없는 파일은 422(학생에게 보일 문장이 `detail`에 있어요).

### 오류

| 상태 | 언제 |
| --- | --- |
| 404 | 없는 공고 |
| 422 | 초안 30자 미만, 없는 문항 번호 |
| 503 | 챗봇 ID 미설정(`SNOWCHAT_FEEDBACK_CHATBOT_ID`, `SNOWCHAT_COACH_CHATBOT_ID`, `SNOWCHAT_DRAFT_CHATBOT_ID`), 크레딧 소진, 점검 중 |
| 400·429·502·504 | `/chat/counsel`과 같음 |
