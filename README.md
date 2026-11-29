# SNOW Scholarship Assistant (SSA)

> 흩어진 교내외 장학 공고를 AI로 구조화하고, 학생 프로필에 맞춰 **지금 지원 가능한 장학금**을 원문 근거·마감일·준비 서류와 함께 보여주는 숙명여대 맞춤 장학 내비게이터
>
> AI-powered scholarship & grant navigator for university students, built on Sookmyung Women's University's SNOWCHAT platform.

**2026 SNOWCHAT AI 서비스 경진대회** 출품작 · 팀 **잡았송**

<!-- TODO: 배포 후 링크 채우기 -->
🔗 **서비스 바로가기**: (배포 URL) · 🎬 **시연 영상**: (링크) · 📄 **API 문서**: (배포 URL)/docs

<!-- TODO: 11/23 MVP 화면 캡처 또는 시연 GIF -->
<!-- ![SSA 시연](docs/demo.gif) -->

---

## 목차

1. [왜 만들었나요](#1-왜-만들었나요)
2. [주요 기능](#2-주요-기능)
3. [동작 방식](#3-동작-방식)
4. [기술 스택](#4-기술-스택)
5. [시작하기](#5-시작하기)
6. [프로젝트 구조](#6-프로젝트-구조)
7. [데이터](#7-데이터)
8. [개인정보·보안 원칙](#8-개인정보보안-원칙)
9. [검증 결과](#9-검증-결과)
10. [협업 규칙](#10-협업-규칙)
11. [팀](#11-팀)
12. [로드맵](#12-로드맵)

---

## 1. 왜 만들었나요

| 문제 | SSA의 해결 방법 |
| --- | --- |
| **장학 정보가 흩어져 있어요.** SNOWE 공지, 단과대 공지, 외부 재단, 한국장학재단을 따로 찾아봐야 해요. | **통합 조건표 + 접속 즉시 맞춤 리스트.** 교내·외부 공고를 같은 형식으로 정리하고, 들어오자마자 지원 가능한 장학금을 마감 임박순으로 보여줘요. |
| **자격 조건을 해석하기 어려워요.** 공고 형식(PDF·HWP·웹)이 제각각이고, 조건이 긴 문장 속에 예외와 섞여 있어요. | **원문 근거가 붙은 자격 판정 + AI 설명.** 판정은 코드가 하고, 모든 결과에 공고 원문 문구와 쪽수를 붙여요. 헷갈리는 조항은 AI에게 물어볼 수 있어요. |
| **지원 준비가 부담스러워요.** 서류 발급처, 발급 기간을 고려한 일정, 지원서 작성 방향을 혼자 챙겨야 해요. | **D-day·서류·발급처 안내 + 지원서 피드백.** 교내·재단 마감을 따로 계산하고, 서류별 발급처를 알려주고, 자기소개서에 장학 취지 기준 피드백을 줘요. |

특히 학내 정보에 익숙하지 않은 **신입생·편입생**과 **경제적 지원이 필요한 학생**이 자격이 되는데도 공고를 몰라 놓치는 정보 격차를 줄이는 것이 목표예요.

<!-- TODO: 설문 결과 수치 넣기 (예: 응답자 N명 중 X%가 "자격이 되는데 몰라서 놓친 경험이 있다") -->

## 2. 주요 기능

| 기능 | 설명 | 상태 |
| --- | --- | --- |
| 맞춤 장학 리스트 | 가상 포털 연동으로 학생 정보를 불러와 지원 가능한 장학금을 마감 임박순으로 표시 (AI 호출 없음) | 🚧 |
| 자격 판정 3상태 | `지원 가능(확인된 조건 기준)` / `확인 필요` / `미충족` | 🚧 |
| 결과 카드 | 판정 근거가 된 공고 원문 문구·쪽수, 교내·재단 D-day, 제출 서류 | 🚧 |
| 서류 체크리스트·발급처 | 서류별 공식 발급처 링크와 발급 소요 기간, 준비 일정 역산 | 🚧 |
| AI에게 자세히 묻기 | 선택한 공고의 조항과 판정 결과를 바탕으로 SNOWCHAT 챗봇이 설명, 빠진 정보는 되물음 | 🚧 |
| 지원서 작성 화면 (`/prepare/write`) | 문항 번호 탭으로 오가며 문항마다 소재 찾기 → 쓰기 → 점검, 「전체」 탭에서 지원서 전체 소재를 문항별로 배분. ① 소재 찾기 대화: 내 경험 목록(엑셀·노션·텍스트 파일 또는 붙여넣기)에서 맞는 경험을 추천하고, 문항·평가 요소에 맞춰 질문을 좁혀 가며 소재 메모와 글의 구성으로 정리 ② 초안 점검: 붙여 넣은 초안을 평가 요소별로 충족·보완 필요로 점검 (대필하지 않음) | 🚧 |
| 예년 공고 시기 | 최근 3년 공고 이력으로 다음 모집 예상 시기 안내 | 🚧 |
| Markdown 내보내기 | 장학금 후보와 준비 서류를 노션 등에 붙여넣기 좋은 형식으로 내보내기 | 🚧 |

> 상태: ✅ 완료 · 🚧 개발 중 · 📝 계획

## 3. 동작 방식

![시스템 구성도](docs/architecture.png)

```txt
[SSA 웹 (React)]
 ├─ 접속 즉시 리스트 ──▶ FastAPI /list   (AI 호출 없이 코드로 판정, 항상 같은 결과)
 └─ AI에게 자세히 묻기 ──▶ FastAPI ──API──▶ [SNOWCHAT Studio 챗봇]

[공고 준비]
 공고 원문 ──▶ 추출 파이프라인 (SNOWCHAT API Gateway) ──▶ JSON 초안 ──▶ 사람 검수 ──▶ PostgreSQL
```

### 설계 원칙: "판정은 코드, 해석과 설명은 AI"

| 담당 | 하는 일 | 이유 |
| --- | --- | --- |
| **코드 (Python)** | 학점·평점·소득구간 비교, D-day·영업일 계산, 글자 수 계산 | 숫자 비교와 날짜 계산에서 생기는 AI 오류를 막고, 같은 입력에 항상 같은 결과를 냄 |
| **SNOWCHAT** | 공고에서 조건 추출, 조항 설명, 빠진 정보 되묻기, 지원서 피드백 | 비정형 문서 이해와 자연어 설명이 필요한 부분 |
| **사람** | 추출 결과를 원문과 대조해 검수·승인 | 승인된 공고만 서비스에 반영 |

- 기본 조회(리스트·결과 카드·서류)는 **AI 호출 0회**로 동작해서 빠르고 크레딧이 들지 않아요.
- 코드가 판단할 수 없는 조건은 숫자로 억지로 바꾸지 않고 `확인 필요`로 표시해요. **틀린 "지원 가능"보다 "확인 필요"가 낫다**는 원칙이에요.

### SNOWCHAT 활용

- **Studio 챗봇 API**: 상담 챗봇(가드레일 → 질문 분류 → 에이전트), 지원서 코치·점검 챗봇을 Studio에서 만들고 백엔드가 API로 호출
- **API Gateway**: 공고 조건 추출 파이프라인에서 LLM 호출 (OpenAI 호환 SDK)
- **가드레일 노드 마스킹**: 모든 챗봇의 첫 노드에서 질문과 지원서 초안 속 연락처·주민등록번호 등을 가린 뒤 에이전트에 전달

## 4. 기술 스택

| 영역 | 기술 |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui |
| Backend | Python, FastAPI, SQLAlchemy, Alembic, Pydantic |
| Database | PostgreSQL (로컬은 Docker Compose) |
| AI | SNOWCHAT Studio 챗봇 API, SNOWCHAT API Gateway |
| 문서 처리 | 경험 목록 파일 변환: openpyxl (XLSX), PyMuPDF (PDF), python-docx (DOCX) |
| 테스트·협업 | pytest, GitHub Actions, OpenAPI → TypeScript 타입 자동 생성 |
| 배포 | <!-- TODO: 호스팅 결정 후 기입 --> |

## 5. 시작하기

### 준비물

- Python 3.11 이상, Node.js 20 이상, Docker Desktop
- SNOWCHAT API 키 (숙명여대 계정에서 발급)

### 1) 저장소 받기

```bash
git clone https://github.com/MinaSeoul/snow-scholarship-assistant.git
cd snow-scholarship-assistant
```

### 2) 환경변수 설정

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

`.env`에 값을 채워요. **실제 키는 절대 커밋하지 않아요.**

| 변수 | 설명 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 연결 주소 |
| `SNOWCHAT_API_KEY` | SNOWCHAT API 키 (개발용은 각자 키) |
| `SNOWCHAT_BASE_URL` | SNOWCHAT API Base URL |
| `SNOWCHAT_COUNSEL_CHATBOT_ID` | 상담 챗봇 ID (Studio 대시보드 URL에 있음) |
| `SNOWCHAT_FEEDBACK_CHATBOT_ID` | 지원서 초안 점검 챗봇 ID |
| `SNOWCHAT_COACH_CHATBOT_ID` | 지원서 소재 찾기 챗봇 ID |
| `VITE_API_BASE_URL` | (frontend/.env) 백엔드 주소, 로컬은 `http://localhost:8000` |

<!-- TODO: 실제 변수 이름이 정해지면 .env.example과 맞추기 -->

### 3) 데이터베이스 실행

```bash
docker compose up -d
```

### 4) 백엔드 실행

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e .
alembic upgrade head             # 테이블 생성
python scripts/seed.py           # 승인된 공고·발급처·이력·가상 학생 적재
uvicorn app.main:app --reload
```

http://localhost:8000/docs 에서 API 문서를 확인할 수 있어요.

### 5) 프론트엔드 실행

```bash
cd frontend
npm install
npm run gen:types                # 백엔드 OpenAPI → src/api/types.ts
npm run dev
```

http://localhost:5173 에서 접속해요.

### 6) 테스트

```bash
cd backend
pytest
```

> `git pull`로 다른 사람이 추가한 공고를 받았다면 `python scripts/seed.py`를 다시 실행하세요.

## 6. 프로젝트 구조

```txt
snow-scholarship-assistant/
├─ frontend/        React + TypeScript (화면별 폴더는 src/pages/)
├─ backend/         FastAPI 서버 (판정·날짜 계산·SNOWCHAT 연동·API)
├─ pipeline/        공고 추출 파이프라인 (교내 PDF → JSON, 한국장학재단 CSV 변환)
├─ eval/            가상 학생 생성기, 추출 정확도·판정 검토표
├─ studio/          SNOWCHAT Studio 챗봇 프롬프트 원본 (노드별)
├─ data/            공고 원문·검수본, 발급처, 공고 이력, 가상 학생
└─ docs/            시스템 구성도, API 명세
```

| 폴더 | 자세한 사용법 |
| --- | --- |
| `pipeline/` | [pipeline/README.md](pipeline/README.md): 원문 넣기 → 실행 → 검수 |
| `studio/` | [studio/README.md](studio/README.md): 챗봇별 모델·노드 구성·게시 이력 |

## 7. 데이터

### 출처

| 데이터 | 출처 | 수집 방식 |
| --- | --- | --- |
| 교내 장학 공고 | 숙명여대 SNOWE 장학 공지 | 팀원이 게시물을 직접 확인해 수집 (자동 크롤링 하지 않음) |
| 외부 장학 정보 | 공공데이터포털 「한국장학재단_학자금지원정보(대학생)」 | CSV 내려받아 변환 |
| 학생 정보 | 팀이 만든 가상 학생 데이터 | 실제 학생 정보 사용하지 않음 |

### 공고 데이터 흐름

```txt
원문 (data/raw/) ──파이프라인──▶ 초안 (data/staging/)
                                    │ 원문과 대조해 수정, review.status = approved
                                    ▼
                      검수본 (data/scholarships/) ──▶ main ──seed.py──▶ PostgreSQL
```

- **공고 1건 = JSON 파일 1개.** 교내·외부 공고를 같은 구조로 저장해서, 판정 코드와 챗봇이 출처를 신경 쓰지 않아요.
- **JSON이 원본, DB는 복사본.** DB를 직접 고치지 않고, JSON을 고쳐 main에 반영한 뒤 시드해요.
- 모든 조건에 **원문 문구와 쪽수**를 붙여요.
- 필드 정의는 [`backend/app/models.py`](backend/app/models.py)의 Pydantic 모델이 기준이에요.

### 자격 판정 규칙

| 판정 | 조건 |
| --- | --- |
| 미충족 | 필수 조건을 확실히 어기거나, 제외 대상에 해당하거나, 중복 수혜가 불가한데 이미 수혜 중 |
| 확인 필요 | 사람이 판단해야 하는 필수 조건이 있거나, 필요한 학생 정보가 비어 있거나, 예외 조항 해석이 필요 |
| 지원 가능(확인된 조건 기준) | 코드로 판정 가능한 필수 조건을 모두 만족하고 확인 필요 사유가 없음 |

우대 조건은 판정에 영향을 주지 않고 결과 카드에 "우대 해당"으로만 표시해요.

## 8. 개인정보·보안 원칙

- 실제 학생 정보 대신 **가상 학생 데이터**로 포털 연동을 가정해 구현했어요. 실제 포털 연동은 향후 대학 검토를 거치는 제안 사항이에요.
- 학생이 쓴 지원서 초안과 소재 찾기 결과(구성·나눈 소재·점검 결과)는 **학생 기기의 브라우저에만** 자동저장하고, 서버·DB·로그·Git 어디에도 저장하지 않아요. 서버는 점검·대화 요청을 처리한 뒤 바로 버리고, 로그에는 글자 수만 남겨요. 경험 목록은 파일에서 바꾼 글만 같은 곳(브라우저)에 저장하고 파일 자체는 저장하지 않으며, 코치 대화 원문은 브라우저에도 저장하지 않아요. (실제 포털 로그인 연동 시에는 본인 동의 후 계정에 저장하는 방식을 검토해요.)
- AI에는 질문에 필요한 공고 조항과 판정 결과만 보내고, 학사정보 원값은 판정 코드에서만 써요.
- API 키는 `.env`와 호스팅 환경변수에만 두고, 브라우저 코드에서 SNOWCHAT을 직접 호출하지 않아요.
- 수집한 공고는 경진대회 개발·테스트 목적으로만 사용해요.

## 9. 검증 결과

<!-- TODO: eval/reports/ 측정 결과로 채우기 -->

| 지표 | 측정 방법 | 결과 |
| --- | --- | --- |
| 조건 추출 정확도 | 공고 31건, 파이프라인 초안을 사람이 검수한 정답 조건표와 비교 | 조건 F1 95.4% (정밀도 96.2%, 재현율 94.7%) |
| 판정 결과 검토 | 가상 학생 12명의 프로필과 실제 공고 31건의 지원 조건 대조 | 조건 충족 여부와 최종 판정 검토 완료 |
| 질문 분류 정확도 | 테스트 질문셋 | - |
| 탐색 시간 | 재학생 사용성 테스트, 기존 방식과 비교 | - |
| 기본 조회 AI 호출 수 | 크레딧 로그 | 0회 |

가상 학생 프로필과 실제 공고별 조건 충족 여부(O/X/?) 검토표는 `backend/.venv/bin/python eval/eval_judge_review.py`로 다시 만들어요.
결과는 `eval/reports/judge_review.md`에 저장됩니다.

## 10. 협업 규칙

- **SNOWCHAT 관련 작업은 공식 문서를 최우선으로 참고해요.** Studio 챗봇(프롬프트·노드·기능 설정)이나 API Gateway 호출을 만들거나 고치기 전에 문서의 해당 페이지를 먼저 확인하고, 문서에 없는 동작은 추측하지 말고 팀에 공유해요.
  - [Studio](https://docs.mindlogic.ai/docs/sookmyung/baze/product/studio) · [전체 소개](https://docs.mindlogic.ai/docs/sookmyung/baze/getting-started/introduction)
- `backend/app/models.py`(데이터 스키마)를 바꾸면 팀원들에게 먼저 알리고 확인을 받아요. 바꾼 뒤에는 `npm run gen:types`를 다시 실행해요.
- `frontend/src/api/types.ts`는 자동 생성 파일이라 직접 고치지 않아요.
- 화면은 각자 자기 `pages/` 폴더만 고치고, 공통 컴포넌트를 바꿀 때는 프론트 뼈대 담당의 확인을 받아요.
- Studio 챗봇은 SNOWCHAT 담당만 편집하고, 프롬프트 원본은 `studio/`에 먼저 반영한 뒤 Studio에 옮겨요.

## 11. 팀

| 이름 | 역할 | 담당 |
| --- | --- | --- |
| 최미나 ([@MinaSeoul](https://github.com/MinaSeoul)) | 팀장 · <!-- 트랙 --> | 일정 관리, 멘토 소통, 설문, 사업계획서 통합, 통합 테스트 |
| <!-- 이름 (@아이디) --> | 백엔드·판정 | FastAPI 서버, DB, 자격 판정, D-day·영업일 계산, 배포 |
| <!-- 이름 (@아이디) --> | 공고 추출 파이프라인 | 공고 추출 파이프라인, 한국장학재단 CSV 변환, 공고 이력표, 발급처 DB |
| <!-- 이름 (@아이디) --> | 가상 학생·평가 | 프론트 뼈대, 가상 포털 API, 가상 학생 생성기, 평가 하네스 |
| <!-- 이름 (@아이디) --> | SNOWCHAT | Studio 상담·피드백 챗봇, 챗봇 호출 모듈, 크레딧 측정 |

공고 수집과 원문 대조 검수는 4명이 나눠 했어요.

## 12. 로드맵

- [ ] 실제 포털 학사정보 연동 (본인 동의 기반, 대학 검토 후)
- [ ] 장학 담당 부서용 공고 등록·검토 화면
- [ ] 관심 장학금 공고 알림
- [ ] 공고 매일 자동 갱신
- [ ] 교내 지원사업·지원금으로 범위 확대
- [ ] SNOWCHAT 스토어용 챗봇 (웹 없이 표 형태로 리스트 제공)

---

<sub>본 프로젝트는 2026 숙명여자대학교 SNOWCHAT AI 서비스 경진대회 출품을 위해 개발되었습니다. 장학 판정 결과는 참고용이며, 최종 지원 자격은 각 공고와 담당 부서를 통해 확인해야 합니다.</sub>
