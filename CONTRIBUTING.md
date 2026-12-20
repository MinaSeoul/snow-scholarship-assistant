# 협업 규칙

> README에 있던 팀 내부 규칙을 이 문서로 옮겼어요.

## 작업 규칙

- **SNOWCHAT 관련 작업은 공식 문서를 최우선으로 참고해요.** Studio 챗봇(프롬프트·노드·기능 설정)이나 API Gateway 호출을 만들거나 고치기 전에 문서의 해당 페이지를 먼저 확인하고, 문서에 없는 동작은 추측하지 말고 팀에 공유해요.
  - [Studio](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio) · [전체 소개](https://docs.mindlogic.ai/docs/sookmyung/baze/getting-started/introduction)
- `backend/app/models.py`(데이터 스키마)를 바꾸면 팀원들에게 먼저 알리고 확인을 받아요. 바꾼 뒤에는 `npm run gen:types`를 다시 실행해요.
- `frontend/src/api/types.ts`는 자동 생성 파일이라 직접 고치지 않아요.
- 화면은 각자 자기 `pages/` 폴더만 고치고, 공통 컴포넌트를 바꿀 때는 프론트 뼈대 담당의 확인을 받아요.
- Studio 챗봇은 SNOWCHAT 담당만 편집하고, 프롬프트 원본은 `studio/`에 먼저 반영한 뒤 Studio에 옮겨요.

## 공고 데이터 규칙

```txt
원문 (data/raw/) ──파이프라인──▶ 초안 (data/staging/)
                                    │ 원문과 대조해 수정, review.status = approved
                                    ▼
                      검수본 (data/scholarships/) ──▶ main ──seed.py──▶ PostgreSQL
```

- **공고 1건 = JSON 파일 1개.** 교내·외부 공고를 같은 구조로 저장해서, 판정 코드와 챗봇이 출처를 신경 쓰지 않아요.
- **JSON이 원본, DB는 복사본.** DB를 직접 고치지 않고, JSON을 고쳐 main에 반영한 뒤 시드해요. (관리자 화면에서 등록·수정한 공고는 운영 DB에 저장돼요.)
- 모든 조건에 **원문 문구와 쪽수**를 붙여요.
- 필드 정의는 [`backend/app/models.py`](backend/app/models.py)의 Pydantic 모델이 기준이에요.
- `git pull`로 다른 사람이 추가한 공고를 받았다면 `backend`에서 `python scripts/seed.py`를 다시 실행해요.
