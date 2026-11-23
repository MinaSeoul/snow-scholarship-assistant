# 실제 공고 사본 (판정 검증용)

😎가 수집한 실제 공고 JSON을 **판정 테스트용으로 복사한 것**이에요 (`backend/tests/test_real_notices.py`).
`data/scholarships/`에 같은 공고가 들어오거나 바뀌어도 이 사본은 그대로 두어, 판정이 바뀌었는지 비교하는 기준으로 써요.

- `IN-`, `EX-KOSAF-`, `EX-MIRAE-`: `data/sample-3` 브랜치 (11/20)
- `EX-YE-2026-*`: `data/ex-ye-6` 브랜치 (11/23). 조건에 `file` 필드가 있어요 (PR #18에서 `models.py`에 반영됨)
- 사본은 수집 당시 형식이라 `quota`가 정수예요. 테스트가 읽을 때 문자열로 바꿔요 (PR #18에서 `quota`가 문자열이 됨)
- 실제 학생 정보는 없어요. 공고 원문 요약뿐이에요
