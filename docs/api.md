# API 명세 요약

> 담당: ① 백엔드·판정

서버를 실행한 뒤 `/docs`에서 자동 생성 문서를 볼 수 있어요. 이 파일에는 요청·응답 예시를 정리해요.

## /list

`GET /list?student_id=VS-001[&status=eligible]` → `ListResponse` (`backend/app/judge_models.py`)

학생 1명을 등록된 모든 장학금에 판정해서 돌려줘요 (AI 호출 없음).

- **정렬**: 지원 가능 → 확인 필요 → 미충족. 같은 상태 안에서는 남은 마감 중 가장 빠른 날 순. 마감이 지난 공고, 마감일 없는 공고는 상태 안에서 맨 뒤.
- **`status` 필터**: `eligible` / `needs_check` / `ineligible`. `counts`는 필터와 상관없이 전체 기준이에요.
- **`dday`**: 카드 배지용 대표 라벨 (`D-3`, `D-DAY`, `마감`, 마감 정보 없으면 `null`). 교내·재단 중 아직 안 지난 마감 가운데 가장 빠른 것 기준이에요.
- **`dday_school` / `dday_foundation`**: 교내·재단 마감을 따로 계산한 값. 없으면 `null`.
- **`closed`**: 가진 마감이 모두 지났을 때만 `true`.

```json
{
  "student_id": "VS-001",
  "counts": { "eligible": 1, "needs_check": 0, "ineligible": 0 },
  "items": [
    {
      "scholarship_id": "DEMO-SCH-001", "name": "데모 전용 가상 장학금", "source": "internal",
      "deadline_school": "2026-12-31", "deadline_foundation": "2027-01-10",
      "dday_school": { "deadline": "2026-12-31", "days_left": 42, "closed": false, "label": "D-42" },
      "dday_foundation": { "deadline": "2027-01-10", "days_left": 52, "closed": false, "label": "D-52" },
      "dday": "D-42", "closed": false,
      "status": "eligible", "label": "지원 가능",
      "summary": { "met": 3, "unmet": 0, "missing": 0, "manual": 0, "total": 3 },
      "missing_fields": []
    }
  ]
}
```

## /judge

`GET /judge?student_id=VS-001&scholarship_id=DEMO-SCH-001` → `JudgeResult` (`backend/app/models.py`)

**판정 상태 3종** (AI 없이 코드로 결정, 항상 같은 결과)

| `status` | `label` | 규칙 |
| --- | --- | --- |
| `eligible` | 지원 가능 | 필수·제외 조건이 모두 `met` (확인된 조건 기준) |
| `needs_check` | 확인 필요 | `unmet` 없음 + `missing` 또는 `manual` 1개 이상 |
| `ineligible` | 미충족 | `unmet` 1개 이상 (정보 부족이 있어도 미충족 우선) |

우대 조건(`type: preferred`)은 `status`에 영향을 주지 않고 표시만 해요.

**조건별 `reasons[].result`**

| 값 | 의미 | 화면 안내 |
| --- | --- | --- |
| `met` | 충족 (제외 조건이면 해당하지 않음) | |
| `unmet` | 미충족 (제외 조건이면 해당함) | |
| `missing` | 학생 정보가 비어 있음 | "내 정보를 입력해 주세요" |
| `manual` | 사람이 판단해야 하거나 코드가 아직 계산하지 못하는 조건 | "공고 원문을 직접 확인해 주세요" |

`missing`이 된 학생 필드는 `missing_fields`로 모아 챗봇이 되물어요. `manual`은 여기에 넣지 않아요.

`reasons[].evidence`는 공고 원문 근거 객체(`quote`, `page`, `source_id`)이고 없으면 `null`이에요. `reasons[].field`는 학생 필드명이고, 아직 자동 판정을 지원하지 않는 조건(`manual`)이면 조건 키가 들어가요. `scholarship_name`은 화면 표시용으로 추가한 필드예요.

```json
{
  "student_id": "VS-002",
  "scholarship_id": "DEMO-SCH-001",
  "scholarship_name": "데모 전용 가상 장학금",
  "status": "needs_check",
  "label": "확인 필요",
  "summary": { "met": 2, "unmet": 0, "missing": 1, "manual": 0, "total": 3 },
  "reasons": [
    { "field": "enrollment_status", "type": "required", "label": "학적", "operator": "eq",
      "required": "재학", "actual": "재학", "result": "met",
      "message": "학적이(가) 재학이에요.", "evidence": null },
    { "field": "gpa_prev", "type": "required", "label": "직전 학기 평점", "operator": "gte",
      "required": 3.5, "actual": null, "result": "missing",
      "message": "직전 학기 평점 정보가 없어요.",
      "evidence": { "quote": "직전 학기 평점 3.5 이상 (데모 가상 문구)", "page": 1, "source_id": null } },
    { "field": "prev_semester_credits", "type": "required", "label": "직전 학기 이수 학점", "operator": "gte",
      "required": 12, "actual": 16, "result": "met",
      "message": "16학점으로 기준(12학점) 이상이에요.", "evidence": null }
  ],
  "missing_fields": ["gpa_prev"]
}
```

데모 기대값(`eval/gold`): VS-001 `eligible`, VS-002 `needs_check`, VS-003 `ineligible`.


## /dday

`GET /dday?scholarship_id=DEMO-SCH-001` → `DdayResponse`

교내 마감(`school`)과 재단 마감(`foundation`)을 따로 계산해요. 한국 시간 기준이고, 없는 쪽은 `null`이에요.

- 마감일만 있으면 그날 23:59:59까지 유효 (`D-DAY`). `YYYY-MM-DDTHH:MM`이면 그 시각까지.
- `label`: `D-3` / `D-DAY` / `마감`. `days_left`는 달력 기준이고 지났으면 음수예요.

```json
{
  "scholarship_id": "DEMO-SCH-001",
  "school": { "deadline": "2026-12-31", "days_left": 42, "closed": false, "label": "D-42" },
  "foundation": { "deadline": "2027-01-10", "days_left": 52, "closed": false, "label": "D-52" }
}
```

## /mock-portal

TODO
