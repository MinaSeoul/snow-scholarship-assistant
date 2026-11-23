# 공고 추출 파이프라인 사용법

> 담당: ②-A 공고 추출 파이프라인

공고 원문(PDF)과 공고 목록 CSV로 조건표 JSON 초안을 만들고, 사람이 검수해 승인하면 서비스에 들어가요.

```
공고 목록 CSV + 원문 PDF ──추출──▶ data/staging/<ID>.json (초안) ──검수·승인──▶ data/scholarships/<source>/<ID>.json (서비스)
```

## 0. 준비 (처음 한 번)
1. 패키지: `pip install openai pymupdf pydantic`
2. 원문: 팀 드라이브의 원문 폴더를 받아 `data/raw/originals/`에 그대로 넣어요. 원문은 **Git에 올리지 않아요**(`.gitignore`).
3. 키: 레포 루트에서 `copy .env.example .env` → `.env`의 `SNOWCHAT_EXTRACT_API_KEY=`에 본인 키를 넣어요.
   키 발급: SNOWCHAT 왼쪽 아래 API Gateway → API 키 → API 키 생성. `.env`도 Git에 올라가지 않아요.
4. 모델: 기본 `claude-haiku-5-5`. 바꾸려면 `.env`에 `SNOWCHAT_EXTRACT_MODEL=모델이름`.
   11/24 테스트에서 가장 싸고 정확했어요(이미지 쪽도 직접 읽음). 공고 1건에 약 $0.005, 30초 안팎.

## 1. 공고 추가하기
- 공고 목록: `data/raw/notice_list_20261101.csv` (Git에 올림). 한 줄이 공고 하나예요.
  마감·금액·선발 규모·연중수시모집·추천서 필요 여부는 이 값이 그대로 조건표에 들어가요.
- 원문: `data/raw/originals/<ID>_notice.pdf`, `<ID>_guide.pdf`, `<ID>_essay_form.pdf`처럼 ID로 시작하게 넣고,
  CSV의 `attachments` 칸에 파일 이름을 쉼표로 적어요. HWP·DOCX는 PDF로 바꿔서 넣어요.
- `*_application_form`, `*_essay_form`, `*_recommendation_form`은 양식이라 내용은 추출하지 않고 "어떤 양식이 있는지"만 기록해요.

## 2. 추출
```
python pipeline/extract_internal.py --estimate EX-2026-024   # 예상 토큰·비용 (모델 호출 없음)
python pipeline/extract_internal.py EX-2026-024 IN-2026-001  # 골라서 추출
python pipeline/extract_internal.py --all                    # 아직 안 한 공고 전부 (staging·scholarships에 있으면 건너뜀)
```
- 결과: `data/staging/<ID>.json`(초안), `<ID>.check.md`(검수 체크리스트)
- 글자가 거의 없거나 큰 이미지(포스터·카드뉴스)가 있는 쪽은 그림으로도 보내서 모델이 직접 읽어요.
- 조건마다 근거 문구가 원문 그 쪽에 실제로 있는지 자동 대조해요. 다른 쪽에서 찾으면 쪽 번호를 고쳐 주고,
  못 찾았거나 이미지 속 글자면 체크리스트에 표시해요.
- 다시 뽑고 싶으면 `data/staging/<ID>.*`를 지우고 다시 실행해요.

## 3. 검수
1. VS Code에서 `data/staging/<ID>.check.md` → `<ID>.json` → 원문 PDF(`data/raw/originals/<ID>_*`)를 나란히 열어요.
2. 체크리스트의 **근거 대조** 항목부터 봐요.
   - `[근거 못 찾음]`: 원문에서 그 문구를 찾아 `evidence`를 원문 그대로 고치고 `file`·`page`를 맞추거나, 없는 조건이면 지워요.
   - `[이미지 속 글자]`: 이미지에서 읽은 문구라 자동 대조를 못 했어요. 원문 이미지와 글자 하나하나 맞는지 봐요.
3. **모델이 남긴 확인 사항**을 읽고 판단해요 (원문끼리 다른 내용, 애매한 해석 등).
4. 원문의 지원 자격·제외·우대 문단을 처음부터 읽으면서 `conditions`와 맞춰 봐요.
   - 빠진 조건 / 원문에 없는 조건
   - 숫자 기준: `value`, `op`(`>=` 이상, `<=` 이하), `unit`(예: 4.5 만점)
   - `judgeable`: 코드가 학생 정보로 판정할 수 있으면 true, 사람이 봐야 하면 false
     (`field`가 `other`이거나 `op`가 `manual`이면 반드시 false. 일부 유형·전형에만 해당하는 조건도 false)
   - `exception`: 예외 조항이 있으면 요약
5. `documents`(제출서류), `application`(신청 방법·면접·추천서), `duplicate_policy`(중복 수혜)를 봐요.
6. 고쳤으면 다시 검사: `python pipeline/extract_internal.py --check EX-2026-024`
   (형식 오류와 근거 불일치를 다시 알려 줘요)

`field` 값 목록과 각 칸의 뜻은 `backend/app/models.py`의 `Condition`, 추출 규칙은 `pipeline/prompts/extract_scholarship.md`에 있어요.

## 4. 승인
```
python pipeline/extract_internal.py --approve EX-2026-024 --reviewer 이름
```
- `review.status`가 approved로 바뀌고 `data/scholarships/<internal|external>/<ID>.json`으로 옮겨져요. 서버는 이 폴더를 바로 읽어요.
- 형식 오류가 있으면 승인되지 않아요.
- 그다음 PR을 올려요. 초안(`data/staging/`)도 Git에 올려서 교차 검수 때 함께 봐요.

## 실행 기록
토큰·비용·시간은 `pipeline/out/extract_log.jsonl`에 쌓여요(Git에 안 올림). 공유할 수치는 노션 개발 일지에 적어요.
