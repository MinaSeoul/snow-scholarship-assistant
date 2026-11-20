# 배포 안내 (Render + Vercel)

> 담당: 🐹 백엔드·판정 · 백엔드는 **Render**, 프론트는 **Vercel**에 올려요. 서비스는 팀 확정 전 추천안이라, 다른 곳을 쓰면 `Dockerfile`과 환경변수 표만 그대로 가져가면 돼요.

```
브라우저 ──▶ Vercel (프론트, 정적 파일)
                │  VITE_API_BASE_URL
                ▼
            Render (백엔드, Docker) ──▶ SNOWCHAT API
                │
                └─ data/ 폴더의 JSON (DB 없음)
```

- 지금 API(`/judge`, `/list`, `/dday`, `/mock-portal`, `/chat/counsel`)는 DB를 쓰지 않아서 **DB 없이 배포**해요. DB가 필요해지면 그때 추가해요.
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
| `SNOWCHAT_API_KEY` | ✔ | SNOWCHAT API 키 (배포용은 팀장의 `ssa-main` 키). 없으면 `/chat/counsel`만 설정 오류(503)가 나요. **이 키 하나를 서비스 전체가 같이 써서 분당 한도와 크레딧이 공유돼요** ([시연·심사 전 확인](#시연심사-전-확인-snowchat-한도와-크레딧) 참고) |
| `SNOWCHAT_COUNSEL_CHATBOT_ID` | | 상담 챗봇 ID. 비우면 기본값 사용 |
| `CORS_ORIGINS` | ✔ | 배포한 프론트 주소. 예: `https://ssa.vercel.app` (끝에 `/` 없이, 여러 개는 쉼표로) |
| `CORS_ORIGIN_REGEX` | | Vercel 미리보기 주소까지 허용하고 싶을 때. 예: `https://ssa-.*\.vercel\.app` |
| `PORT` | | Render가 자동으로 넣어요 |

**Vercel (프론트)**

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | ✔ | 백엔드 주소. 예: `https://ssa-api.onrender.com` (끝에 `/` 없이). **빌드할 때 들어가므로 바꾸면 다시 배포해야 해요** |

## 순서

백엔드를 먼저 올려 주소를 받고, 그 주소를 프론트에 넣고, 프론트 주소를 다시 백엔드에 알려 주는 순서예요.

1. **Render 가입 → GitHub 저장소 연결** (저장소 접근 권한이 있는 계정으로)
2. **백엔드 배포**: Render에서 *New → Blueprint*로 이 저장소를 고르면 `render.yaml`을 읽어 `ssa-api`를 만들어요. 환경변수 입력창이 나오면 `SNOWCHAT_API_KEY`를 넣고, `CORS_ORIGINS`는 일단 비워 둬요.
3. **백엔드 주소 확인**: 배포가 끝나면 `https://ssa-api.onrender.com` 같은 주소가 생겨요. 브라우저로 `<주소>/health`를 열어 `{"status":"ok"}`가 나오는지, `<주소>/docs`가 열리는지 확인해요.
4. **Vercel 가입 → 저장소 연결**: *Add New → Project*에서 이 저장소를 고르고 **Root Directory를 `frontend`**로 지정해요(프레임워크는 Vite로 자동 인식돼요).
5. **프론트 환경변수**: `VITE_API_BASE_URL`에 3번의 백엔드 주소를 넣고 배포해요.
6. **프론트 주소를 백엔드에 알리기**: Vercel이 준 주소(예: `https://ssa.vercel.app`)를 Render의 `CORS_ORIGINS`에 넣고 저장해요. 환경변수를 바꾸면 Render가 다시 배포해요.
7. **확인**: 프론트 주소를 열어 가상 학생을 고르면 맞춤 리스트가 나오고, 장학금을 눌러 상세 화면이 열리는지 확인해요.

## 배포 후 확인 목록

- [ ] `<백엔드>/health` → `{"status":"ok"}`
- [ ] `<백엔드>/list?student_id=VS-0001` → 데모 장학금 1건이 `eligible`로 나옴
- [ ] 프론트에서 학생 선택 → 리스트 → 상세 화면까지 열림 (브라우저 개발자 도구에 CORS 오류가 없음)
- [ ] 프론트에서 새로고침해도 화면이 그대로 열림 (404가 나오면 `vercel.json`이 반영됐는지 확인)
- [ ] 챗봇: `/chat/counsel` 호출이 성공함 (`SNOWCHAT_API_KEY`가 맞는지)
- [ ] **시연 전**: `ssa-main` 계정의 SNOWCHAT 크레딧 잔액을 확인함 (아래 참고)

## 시연·심사 전 확인 (SNOWCHAT 한도와 크레딧)

배포 서버는 팀장 계정(`ssa-main`)의 키 **하나**만 써요. 그래서 상담 챗봇의 한도가 **서비스 전체**에 걸려요.

| 항목 | 내용 | 할 일 |
| --- | --- | --- |
| **분당 30건 제한** | SNOWCHAT 챗봇 채팅은 키 주인 계정 기준 분당 30건이에요. 접속한 모든 사람이 같이 써요 | 사용성 테스트·심사에서 여러 명이 동시에 질문하면 429가 날 수 있어요. 시연은 한 번에 한 명씩, 테스트는 인원을 나눠서 해요 |
| **크레딧 소진** | 크레딧이 떨어지면 챗봇이 503을 내요 | 시연 전에 `ssa-main` 계정 크레딧 잔액을 확인해요 |

`/chat/counsel` 오류 응답 (요청·응답 본문은 그대로이고 오류만 늘었어요)

| 상태 | 뜻 | 화면에서 |
| --- | --- | --- |
| 400 | SNOWCHAT 안전 필터가 질문을 거부 | 같은 질문은 또 거부돼요. 다시 시도 버튼 대신 `detail` 안내("표현을 바꿔 다시 질문해 주세요")를 보여줘요 |
| 429 | 분당 속도 제한 | `Retry-After` 헤더(기다릴 초)가 같이 와요. 다시 시도 버튼 |
| 503 | 키 없음 · **크레딧 소진** · SNOWCHAT 점검 중 | 셋 다 조건별 설명(`reasons`의 `message`)을 대신 보여줘요 |
| 502·504 | 상위 서버 오류·시간 초과 | 다시 시도 |

판정(`/judge`, `/list`)은 SNOWCHAT을 쓰지 않고 코드로만 계산해서, 한도와 크레딧 문제가 있어도 **리스트와 상세 화면은 정상 동작**해요.

## 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| 프론트에서 "서버에 연결할 수 없습니다" | `VITE_API_BASE_URL`이 백엔드 주소인지, 바꾼 뒤 프론트를 다시 배포했는지 |
| 브라우저 콘솔에 CORS 오류 | Render의 `CORS_ORIGINS`가 **프론트 주소와 정확히 같은지** (`https://`, 끝의 `/` 없음). Vercel 미리보기 주소는 `CORS_ORIGIN_REGEX` 필요 |
| 첫 접속이 수십 초 걸림 | 무료 플랜은 잠들었다 깨어나요. `render.yaml`의 `plan`을 `starter` 이상으로 두면 안 잠들어요 |
| 리스트가 비어 있음 | 공고 JSON이 `data/scholarships/{internal,external}/`에 있고 `id`·`conditions`가 있는지, `main`에 반영돼 다시 배포됐는지 |
| 챗봇만 실패 | `SNOWCHAT_API_KEY`가 비어 있거나 틀림. Render 로그에서 확인 (키는 로그에 남지 않아요) |
| 챗봇이 429 | 서비스 전체가 분당 30건을 같이 써요. `Retry-After` 초만큼 기다린 뒤 다시 시도해요. 프론트가 못 읽으면 CORS의 `expose_headers=["Retry-After"]`가 반영됐는지 확인해요 |
| 챗봇이 503 | 키가 없거나, **크레딧이 소진됐거나**, SNOWCHAT 점검 중이에요. `ssa-main` 크레딧 잔액부터 확인해요 |

## 로컬에서 이미지 확인 (Docker Desktop이 있을 때)

```bash
docker build -t ssa-api .
docker run --rm -p 8000:8000 -e CORS_ORIGINS=http://localhost:5173 ssa-api
# http://localhost:8000/health
```

## 참고

- **요금:** 무료 한도와 가격은 자주 바뀌어요. 가입 전에 각 서비스의 현재 요금 페이지를 확인해요. 시연 중에 잠들면 곤란하니 시연 기간만 유료 인스턴스를 쓰는 걸 권해요.
- **비밀 값:** API 키는 대시보드 환경변수로만 넣고, 저장소와 PR에는 적지 않아요. `.env`는 커밋하지 않아요.
- **계정:** 결제 수단이 필요할 수 있어서 누구 계정으로 만들지 팀에서 정해요.
- **검증 범위:** `Dockerfile`은 이 문서를 쓴 PC에 Docker가 없어 이미지 빌드까지는 확인하지 못했고, 같은 구조(`backend/` + `data/`)로 서버를 띄워 `/health`, `/list`, CORS 동작을 확인했어요. 첫 배포 때 Render 빌드 로그를 한 번 확인해 주세요.
