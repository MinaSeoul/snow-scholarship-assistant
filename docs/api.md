# API 명세 요약

> 담당: ① 백엔드·판정

서버를 실행한 뒤 `/docs`에서 자동 생성 문서를 볼 수 있어요. 이 파일에는 요청·응답 예시를 정리해요.

## /list

TODO

## /judge

`GET /judge?student_id=VS-001&scholarship_id=DEMO-SCH-001` → `JudgeResponse` (`backend/app/judge_models.py`)

**판정 상태 3종** (AI 없이 코드로 결정, 항상 같은 결과)

| `status` | `label` | 규칙 |
| --- | --- | --- |
| `eligible` | 지원 가능 | 모든 조건 `met` (확인된 조건 기준) |
| `needs_check` | 확인 필요 | `unmet` 없음 + `unknown` 1개 이상 (학생 값 누락·공고 모호) |
| `ineligible` | 미충족 | `unmet` 1개 이상 (누락이 있어도 미충족 우선) |

조건별 `result`는 `met` / `unmet` / `unknown`. `unknown`이 된 학생 필드는 `missing_fields`로 모아 챗봇이 되물어요.

```json
{
  "student_id": "VS-002",
  "scholarship_id": "DEMO-SCH-001",
  "status": "needs_check",
  "label": "확인 필요",
  "summary": { "met": 2, "unmet": 0, "unknown": 1, "total": 3 },
  "conditions": [
    { "field": "enrollment_status", "label": "학적", "operator": "eq", "required": "재학",
      "actual": "재학", "result": "met", "reason": "재학 중이에요.", "evidence": null },
    { "field": "gpa_prev", "label": "직전 학기 평점", "operator": "gte", "required": 3.5,
      "actual": null, "result": "unknown", "reason": "직전 학기 평점 정보가 없어요.",
      "evidence": { "quote": "직전 학기 평점 3.5 이상", "page": 1, "source_id": null } },
    { "field": "prev_semester_credits", "label": "직전 학기 이수 학점", "operator": "gte", "required": 12,
      "actual": 16, "result": "met", "reason": "16학점으로 기준(12) 이상이에요.", "evidence": null }
  ],
  "missing_fields": ["gpa_prev"]
}
```

데모 기대값(`eval/gold`): VS-001 `eligible`, VS-002 `needs_check`, VS-003 `ineligible`.


## /dday

TODO

## /mock-portal

TODO
