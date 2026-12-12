# 배포 안내 (Render + Vercel)

> 담당: 🐹 백엔드·판정 · 백엔드는 **Render**(무료 플랜), 프론트는 **Vercel**에 올렸어요. 서비스는 확정됐고, 11/21에 실제로 배포해서 아래 "순서"를 그 기록으로 바꿨어요. 다른 곳을 쓰면 `Dockerfile`과 환경변수 표만 그대로 가져가면 돼요.

현재 배포 주소

| 구분 | 주소 |
| --- | --- |
| 백엔드 (Render) | https://snow-scholarship-assistant.onrender.com |
| 프론트 (Vercel) | https://snow-scholarship-assistant.vercel.app |

```
브라우저 ──▶ Vercel (프론트, 정적 파일)
                │  VITE_API_BASE_URL
                ▼
            Render (백엔드, Docker) ──▶ SNOWCHAT API
                │
                └─ data/ 폴더의 JSON (DB 없음)
```

- 지금 API(`/judge`, `/list`, `/dday`, `/mock-portal`, `/chat/counsel`)는 DB를 쓰지 않아서 **DB 없이 배포**해요. DB가 필요해지면 그때 추가해요.
- **(선택) PostgreSQL**: Render 환경변수에 `DATABASE_URL`을 넣으면 서버가 시작할 때 `data/`의 공고·발급처·이력·가상 학생을 DB에 다시 넣고(`app/db/seed.py`) 그 뒤로는 DB에서 읽어요. `DATABASE_URL`이 없거나 시드가 실패하면 지금처럼 파일에서 읽어요(서버는 멈추지 않아요). 로컬에서 시드만 돌리려면 `backend`에서 `python scripts/seed.py`예요. Alembic 마이그레이션은 아직 없고 테이블은 시작할 때 만들어요.
- **배포 서버에는 원문 PDF(`data/raw/originals`)가 없어요.** 교내 공고는 로그인해야 보이는 학내 게시물이라 저장소에 두지 않아요. 파일이 없으면 화면은 "공고 원문에서 확인"으로 안내하고 파일 주소(`/scholarships/{id}/files/{파일}`)는 404예요. 첨부파일이 바로 열리게 하려면 관리자 화면에서 올리거나, 배포 DB의 `DATABASE_URL`로 `python scripts/upload_originals.py --apply`를 한 번 실행해요 (학내 공고는 기본으로 건너뛰어요). 그래서 원문 내려받기 테스트 2개(`test_scholarship_original_pdf`, `test_scholarship_application_form_download`)는 PDF가 없는 환경에서 건너뛰어요.
- 공고·가상 학생 데이터는 `data/` 폴더의 JSON이에요. `main`에 반영하면 Render가 자동으로 다시 배포해요.

## 준비된 파일

| 파일 | 역할 |
| --- | --- |
| `Dockerfile` | 백엔드 이미지. 저장소 루트에서 빌드하고 `backend/`와 `data/`를 넣어요 |
| `.dockerignore` | 프론트·문서·원본 공고 파일 등 서버에 필요 없는 것을 뺌 |
| `render.yaml` | Render 설정(Blueprint). 서비스 이름, 헬스체크, 환경변수 이름 |
| `frontend/vercel.json` | 새로고침해도 화면이 열리도록 모든 주소를 `index.html`로 보냄 |
| `backend/app/config.py` | `CORS_ORIGINS` 환경변수를 읽어 허용할 프론트 주소를 정함 |

## 환경변수

**Render (백엔드)** — 값은 대시보드에서 직접 입력해요. 저장소에 적지 않아요.

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `SNOWCHAT_API_KEY` | ✔ | SNOWCHAT API 키 (배포용은 팀장 키). 없으면 `/chat/counsel`만 설정 오류가 나요 |
| `SNOWCHAT_EXTRACT_API_KEY` | | 관리자 공고 자동 채우기용 키. 비우면 `SNOWCHAT_API_KEY` 사용 |
| `SNOWCHAT_COUNSEL_CHATBOT_ID` | | 상담 챗봇 ID. 비우면 기본값 사용 |
| `SNOWCHAT_LIST_CHATBOT_ID` | | 목록 상담 챗봇 ID(59859, 맞춤 목록·캘린더의 챗봇 버튼). 비우면 `/chat/overview`만 503 |
| `SNOWCHAT_DRAFT_CHATBOT_ID` | | 지원서 초안 챗봇 ID. 비우면 `/feedback/draft`가 503 (점검·코치 챗봇은 `SNOWCHAT_FEEDBACK_CHATBOT_ID`, `SNOWCHAT_COACH_CHATBOT_ID`) |
| `SNOWCHAT_DRAFT_API_KEY` | | 초안 챗봇이 `SNOWCHAT_API_KEY`와 **다른 계정**에 있을 때만, 그 계정의 키. 비우면 `SNOWCHAT_API_KEY` 사용 |
| `CORS_ORIGINS` | ✔ | 배포한 프론트 주소. 예: `https://ssa.vercel.app` (끝에 `/` 없이, 여러 개는 쉼표로) |
| `CORS_ORIGIN_REGEX` | | Vercel 미리보기 주소까지 허용하고 싶을 때. 예: `https://ssa-.*\.vercel\.app` |
| `PORT` | | Render가 자동으로 넣어요 |
| `ADMIN_PASSWORD` | | 관리자 로그인 비밀번호 (없으면 관리자 API가 503). 선택: `ADMIN_ID`(기본 `AD-0001`) |
| `ADMIN_SECRET` | 권장 | 관리자 로그인 토큰 서명용 긴 임의 문자열. 비우면 `ADMIN_PASSWORD`로 대신 서명하고 서버 시작 때 경고가 나와요 |
| `DATABASE_URL` | | 운영 DB 주소. 비우면 파일에서 읽고 첨부 원문·알림·프로필 자료 저장은 쓸 수 없어요 |
| `AI_RATE_PER_IP_PER_MIN`, `AI_RATE_GLOBAL_PER_MIN`, `AI_MAX_CONCURRENT`, `AI_DAILY_BUDGET` | | AI 호출 제한(기본 IP당 분당 12 · 전체 분당 25 · 동시 6 · 하루 800). 0 이하면 해당 제한을 꺼요 |
| `ADMIN_LOGIN_MAX_FAILS_PER_IP`, `ADMIN_LOGIN_MAX_FAILS_GLOBAL`, `ADMIN_LOGIN_LOCK_SECONDS` | | 관리자 로그인 실패 제한(기본 IP당 5회 · 전체 40회 · 잠금 600초) |
| `MAIL_PROVIDER` | | 마감 알림 메일 서비스: `resend` 또는 `brevo`. 비우면 메일을 보내지 않아요(알림함 알림은 그대로) |
| `MAIL_API_KEY` | | 메일 서비스의 API 키 (코드·문서에 적지 않아요) |
| `MAIL_FROM` | | 보내는 주소. **메일 서비스에서 인증한 주소**여야 해요 |
| `MAIL_FROM_NAME` | | 보내는 사람 이름 (기본 `SSA 장학 알림`) |
| `PUBLIC_APP_URL` | | 메일 속 링크의 프론트 주소 (기본 `https://snow-scholarship-assistant.vercel.app`) |
| `CRON_TOKEN` | | 하루 1회 작업(`POST /internal/deadline-alerts/run`)을 보호하는 값. 없으면 그 호출이 503이에요 |

**Vercel (프론트)**

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | ✔ | 백엔드 주소. 예: `https://snow-scholarship-assistant.onrender.com` (끝에 `/` 없이). **빌드할 때 들어가므로 바꾸면 다시 배포해야 해요** |

## 마감 알림 메일 설정

마감 알림은 **알림함 알림**(항상 동작)과 **메일**(설정해야 동작)로 나뉘어요. 메일을 쓰려면 아래를 해요.

**1. 메일 서비스는 HTTPS API 방식이어야 해요.** Render 무료 플랜은 **SMTP 포트(25·465·587)로 나가는 연결을 막아요**(2025년 9월부터, [Render 공지](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports)). 그래서 Gmail 같은 SMTP는 배포 서버에서 쓸 수 없고, Resend나 Brevo처럼 HTTPS로 호출하는 API를 써요.

| 서비스 | 무료 한도(확인한 정보) | 주의 |
| --- | --- | --- |
| Resend (`MAIL_PROVIDER=resend`) | 하루 100통, 월 3,000통 | **도메인을 인증하기 전에는 자기 계정 주소로만 보낼 수 있어요** (`onboarding@resend.dev`). 시연에서 팀원 한 명에게 테스트 발송을 보여 주는 정도에 맞아요 |
| Brevo (`MAIL_PROVIDER=brevo`) | 하루 300통 | 보내는 주소 인증이 필요해요. 임의의 받는 주소로 보낼 수 있는지와 Gmail 주소를 보내는 주소로 쓸 수 있는지는 **확인하지 못했어요**(서비스 설정에서 확인) |

- 두 서비스의 요청 형식은 공식 문서 기준으로 만들었고 **실제 키로 보내 본 적은 없어요.** 키를 넣은 뒤 관리자 `POST /admin/alerts/test-send`로 한 통을 보내 확인해요

**2. Render 환경변수**: `MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM`을 넣어요(`MAIL_FROM_NAME`, `PUBLIC_APP_URL`은 선택). 넣고 저장하면 Render가 다시 배포해요.

**3. 하루 1회 호출**: 무료 플랜에는 믿을 만한 예약 작업이 없어서(GitHub Actions 예약은 실행되지 않았어요) 외부 무료 서비스가 부르게 해요.
- [cron-job.org](https://cron-job.org) 같은 서비스에서 새 작업을 만들어요: 주소 `https://snow-scholarship-assistant.onrender.com/internal/deadline-alerts/run`, **방식 POST**, 헤더 `X-Cron-Token: <CRON_TOKEN 값>`, 매일 오전 9시(한국 시간)
- Render 환경변수 `CRON_TOKEN`에는 임의의 긴 문자열을 넣고 같은 값을 위 헤더에 넣어요
- 서버가 잠들어 있어도 이 호출이 깨워요(첫 응답이 느릴 수 있으니 제한 시간을 60초 이상으로)
- 확인: 응답의 `mail_configured`와 `mail.sent`, 관리자 `GET /admin/alerts`

**메일이 없어도 알림함 알림은 동작해요.** 알림함 알림은 학생이 알림함을 열 때 만들어서 위 설정과 상관없어요.

## 순서

백엔드를 먼저 올려 주소를 받고, 그 주소를 프론트에 넣고, 프론트 주소를 다시 백엔드에 알려 주는 순서예요. 아래는 11/21에 실제로 한 방법이에요.

### 백엔드 (Render, 무료 플랜)

1. **Render 가입 → GitHub 저장소 연결**
2. **웹 서비스를 직접 만들어요.** *New → Web Service*에서 저장소를 고르고 Language는 **Docker**, Dockerfile 경로는 `./Dockerfile`, 루트 디렉터리는 비워 둬요. Instance Type은 **Free**, Health Check Path는 `/health`예요.
   - `render.yaml`로 *New → Blueprint*를 써도 돼요(`plan: free`로 맞춰 뒀어요). 환경변수 이름이 모두 들어 있고 값은 대시보드에서 넣어요.
3. **환경변수**: `SNOWCHAT_API_KEY`를 넣어요. `CORS_ORIGINS`는 프론트를 배포한 뒤에 넣어요.
4. **확인**: `<주소>/health`가 `{"status":"ok"}`, `<주소>/docs`가 열리는지 봐요. Docker 이미지 빌드는 첫 배포에서 문제없이 끝났어요.

### 프론트 (Vercel, CLI로 배포)

저장소 소유주와 배포하는 사람이 다르면 *Add New → Project* 목록에 저장소가 **뜨지 않아요.** 저장소가 소유주 개인 계정의 비공개 저장소이고 Vercel 무료(Hobby) 플랜이라, 소유주가 Vercel GitHub 앱을 설치해 줘도 다른 계정에서는 보이지 않았어요. 그래서 CLI로 올려요.

1. `frontend` 폴더에서 처음 한 번만 로그인과 프로젝트 만들기를 해요.
   ```powershell
   cd frontend
   npx vercel login
   npx vercel
   ```
   Link to existing project는 `n`, Directory는 `./`로 답해요.
2. **환경변수**: 빌드할 때 들어가므로 넣은 뒤에 다시 배포해야 해요.
   ```powershell
   npx vercel env add VITE_API_BASE_URL production   # 값: 백엔드 주소 (끝에 / 없이)
   ```
3. **운영 배포**: 아래 "다시 배포할 때"의 명령으로 올려요.
4. **프론트 주소를 백엔드에 알리기**: Vercel 주소를 Render의 `CORS_ORIGINS`에 넣고 저장해요. 저장하면 Render가 다시 배포해요.
5. **확인**: 프론트 주소를 열어 가상 학생을 고르면 맞춤 리스트가 나오고, 장학금을 눌러 상세 화면이 열리는지 봐요. 개발자 도구 콘솔에 오류가 없어야 해요.

### 다시 배포할 때 (프론트)

**12/11부터 자동 배포해요.** `main`에 `frontend/` 변경이 올라오면 GitHub Actions(`.github/workflows/deploy-frontend.yml`)가 Vercel 운영 배포를 해요. 저장소 밖으로 복사해서 올리기 때문에 아래 `TEAM_ACCESS_REQUIRED` 문제도 피해요.
- 저장소 *Settings → Secrets and variables → Actions*에 `VERCEL_TOKEN`(Vercel 팀 멤버의 토큰), `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`(`frontend/.vercel/project.json`의 `orgId`, `projectId`)가 있어야 해요
- 손으로 다시 배포하려면 *Actions → Deploy frontend (Vercel) → Run workflow*를 눌러요
- `VITE_API_BASE_URL`은 지금처럼 Vercel 프로젝트 환경변수에서 읽어 와요

Actions가 안 될 때는 아래처럼 CLI로 올려요.

최신 커밋의 작성자가 Vercel 팀 멤버가 아니면 `TEAM_ACCESS_REQUIRED`로 배포가 막혀요(예: 소유주가 쓴 커밋). git 정보가 없으면 검사가 없으므로 **저장소 밖으로 복사해서** 올려요.

```powershell
cd <저장소 루트>
$tmp = "$env:TEMP\ssa-front-deploy"
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
robocopy frontend $tmp /E /XD node_modules dist .git
cd $tmp
```

복사한 폴더에 `.vercel/`(프로젝트 연결 정보)이 **없으면** Vercel이 폴더 이름(`ssa-front-deploy`)으로 새 프로젝트를 만들어 올려요. 이 프로젝트에는 `VITE_API_BASE_URL`이 없어서 서버를 못 찾는 빌드가 돼요. 그래서 배포 전에 기존 프로젝트에 연결하고, 연결하면서 생기는 `.env.local`(인증 토큰)은 지워요.

```powershell
npx vercel link --yes --project snow-scholarship-assistant
Remove-Item .env.local -Force -ErrorAction SilentlyContinue
npx vercel --prod --yes
```

`.vercel/project.json`의 `projectName`이 `snow-scholarship-assistant`인지 확인하세요. 배포 결과의 Production URL이 `https://snow-scholarship-assistant.vercel.app`이어야 해요. 다른 주소(`ssa-front-deploy...`)가 나오면 새 프로젝트로 올라간 것이니 위 순서로 다시 해요. `frontend/.vercel/`은 `.gitignore`에 있어요. 커밋하지 않아요.

배포 후에는 화면의 API 주소가 바뀌었는지 번들로 확인할 수 있어요. 번들 안에 `localhost:8000`이 남아 있으면 환경변수가 반영되지 않은 빌드예요.

## 시연 모드 (시연 기준일)

공고 31건은 그대로 두고, 서버와 화면이 **시연 기준일을 '오늘'로 보게** 해요. 기준일 2026-11-28에는 31건 중 14건이 진행 중이고, 결과 발표(11/27)가 지난 `IN-2026-004`(DR. BEN KIM 장학)로 수혜 여부 알림까지 보여 줄 수 있어요. 시연 학생 눈송이(`VS-0001`)가 지원할 수 있는 공고예요.

| 어디 | 환경변수 | 값 |
| --- | --- | --- |
| Render (백엔드) | `DEMO_TODAY` | `2026-11-28` |
| Vercel (프론트) | `VITE_DEMO_TODAY` | `2026-11-28` (빌드할 때 들어가요 → 바꾸면 다시 배포) |

- 두 값은 **같아야** 해요. 백엔드 값은 `GET /health/data`의 `demo_today`로 확인해요 (시연 모드일 때만 보여요).
- 날짜만 바뀌고 시각은 지금 시각이에요. D-day·진행/마감 구분·마감 알림·수혜 여부 알림이 모두 기준일을 따라요.
- 관리자 작업 기록(수정 내역·마지막 확인)도 기준일 날짜로 남아요. 로그인 만료·AI 하루 예산은 실제 시각을 써요.
- 시연 모드에서는 마감 알림 **메일을 보내지 않아요** (`/internal/deadline-alerts/run`이 409).

**시연 직전 초기화** (시연 모드일 때만 동작)

```
POST /internal/demo/reset
X-Cron-Token: <CRON_TOKEN 값>
```

- 지원·수혜 기록, 관심 공고, 알림함, 마감 알림 기록을 비워요 (공고·동의·프로필 입력은 그대로).
- 공고 31건의 관리자 수정 내역·마지막 확인 시각을 기준일 전 시각으로 다시 넣어요 (`data/demo/admin_history.json`, 내용은 검수 전 추출 초안과 승인본의 실제 차이). 리허설 중 관리자가 한 수정은 지워지고, 관리자가 직접 등록한 공고는 그대로예요. 빼려면 본문에 `{"admin_history": false}`.
- 시연 학생 `VS-0001`(눈송이)에게 `IN-2026-004`를 **지원 준비 중**으로 1건 넣어요. 로그인해서 알림함을 열면 "수혜 결과를 알려 주세요"가 떠 있어요.
- 다른 학생·공고로 하려면 본문에 `{"student_id": "VS-0002", "scholarship_id": "EX-2026-021"}`처럼 보내요.

시연이 끝나면 두 환경변수를 지우고 프론트를 다시 배포해요.

## 배포 후 확인 목록

- [ ] `<백엔드>/health` → `{"status":"ok"}`
- [ ] `<백엔드>/list?student_id=VS-0001` → 장학금 31건이 나오고 `counts`가 `eligible` 0 · `needs_check` 27 · `ineligible` 4, `warnings`가 비어 있음
- [ ] 프론트에서 학생 선택 → 리스트 → 상세 화면까지 열림 (브라우저 개발자 도구에 CORS 오류가 없음)
- [ ] 프론트에서 새로고침해도 화면이 그대로 열림 (404가 나오면 `vercel.json`이 반영됐는지 확인)
- [ ] 챗봇: `/chat/counsel` 호출이 성공함 (`SNOWCHAT_API_KEY`가 맞는지)

## 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| 프론트에서 "서버에 연결할 수 없습니다" | `VITE_API_BASE_URL`이 백엔드 주소인지, 바꾼 뒤 프론트를 다시 배포했는지 |
| 브라우저 콘솔에 CORS 오류 | Render의 `CORS_ORIGINS`가 **프론트 주소와 정확히 같은지** (`https://`, 끝의 `/` 없음). Vercel 미리보기 주소는 `CORS_ORIGIN_REGEX` 필요 |
| 첫 접속이 수십 초 걸림 | 무료 플랜은 15분쯤 요청이 없으면 잠들었다 깨어나요. 시연 전에 `/health`를 한 번 열어 깨워 두거나, 시연 기간만 Starter 이상으로 올려요 |
| Vercel 배포가 `TEAM_ACCESS_REQUIRED`로 막힘 | 최신 커밋 작성자가 Vercel 팀 멤버가 아니에요. 위 "다시 배포할 때"처럼 저장소 밖으로 복사해서 배포해요 |
| 배포 결과 주소가 `ssa-front-deploy...`임 | 복사본이 기존 프로젝트와 연결되지 않아 새 프로젝트로 올라갔어요. 위 "다시 배포할 때"의 `vercel link`를 하고 다시 배포해요 |
| 프론트가 `localhost:8000`을 호출함 | `VITE_API_BASE_URL`이 없거나 넣은 뒤 다시 배포하지 않은 빌드예요. `npx vercel env ls`로 Production에 있는지 확인하고 다시 배포해요 |
| Vercel *Add New → Project*에 저장소가 안 뜸 | 소유주 개인 계정의 비공개 저장소라서 그래요. CLI로 배포해요 |
| 리스트가 비어 있음 | 공고 JSON이 `data/scholarships/{internal,external}/`에 있고 `id`·`conditions`가 있는지, `main`에 반영돼 다시 배포됐는지 |
| 챗봇만 실패 | `SNOWCHAT_API_KEY`가 비어 있거나 틀림. Render 로그에서 확인 (키는 로그에 남지 않아요) |
| 초안 챗봇만 실패 (로그 `feature: feedback_draft`, `http_status: 404`) | 챗봇이 `SNOWCHAT_API_KEY`와 다른 계정에 있어 그 키로는 보이지 않음. 챗봇 소유 계정의 키를 `SNOWCHAT_DRAFT_API_KEY`에 넣거나 챗봇을 같은 계정으로 옮김 |

## 로컬에서 이미지 확인 (Docker Desktop이 있을 때)

```bash
docker build -t ssa-api .
docker run --rm -p 8000:8000 -e CORS_ORIGINS=http://localhost:5173 ssa-api
# http://localhost:8000/health
```

## 참고

- **요금:** 무료 한도와 가격은 자주 바뀌어요. 각 서비스의 현재 요금 페이지를 확인해요. 지금은 Render 무료 플랜이라 잠들 수 있어요. 시연 중에 잠들면 곤란하니 시연 기간만 유료 인스턴스를 쓰는 걸 권해요. `render.yaml`은 Blueprint용이고 지금 배포(무료 플랜)와 같은 설정(`plan: free`, 서비스 이름 `snow-scholarship-assistant`)으로 맞춰 뒀어요. 시연 기간에 올리려면 `plan`을 `starter`로 바꿔요.
- **비밀 값:** API 키는 대시보드 환경변수로만 넣고, 저장소와 PR에는 적지 않아요. `.env`는 커밋하지 않아요.
- **계정:** Render와 Vercel 모두 한 팀원의 계정으로 만들어져 있어요. 배포 설정을 바꾸려면 그 계정이 필요해요.
- **검증 범위:** 배포한 서버에서 `/health`, `/list`, `/judge`, `/mock-portal/students`, `/chat/counsel`(SNOWCHAT 호출, 크레딧 약 5.6), CORS 허용·차단, 프론트 화면(학생 선택 → 리스트 → 상세, 새로고침)을 확인했어요.
