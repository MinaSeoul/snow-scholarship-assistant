# SSA 디자인 가이드 (웹)

SSA 웹 화면의 색, 글꼴, 모양을 정리한 문서예요. **웹에만 적용해요.** PPT·Canva·발표용 그래프는 지금처럼 숙명여대 공식 색([docs/design/palette.md](docs/design/palette.md))을 써요.

- 메인 색은 보라 팔레트예요. 페이지 배경은 연보라 기운이 아주 옅게 도는 연한 회색이고, 글씨 회색은 따뜻한 쪽으로 옮기고, 테두리는 연보라로 통일했어요.
- 글꼴은 그대로예요. 제목은 숙명눈꽃체, 본문은 Pretendard를 써요.
- **색은 코드 한 곳(`frontend/src/lib/palette.ts`)에서만 정해요.** Tailwind 색 이름과 CSS 변수는 그 파일에서 자동으로 만들어져요.
- **화면 코드에 `#hex`를 직접 쓰지 마세요.** 새 색이 필요하면 `palette.ts`에 이름을 붙여 추가하고 이 문서에도 적어요.
- 대비값은 WCAG 기준이에요. 본문 글씨는 4.5:1 이상, 큰 글씨와 아이콘은 3:1 이상이어야 해요.

> 코드에 반영돼 있어요. 아래 "화면 패턴"은 학생 공고 카드·세부 공고·마이페이지와 관리자 화면에서 실제로 쓰는 모양을 정리한 거예요. 새 화면도 이 패턴을 따라요.

## 브랜드 팔레트 (6색)

| HEX | 이름 | 쓰는 곳 | 흰 바탕 대비 | 글씨로 쓰기 |
| --- | --- | --- | --- | --- |
| `#5F0080` | Purple | 메인: 버튼, 링크, 선택된 메뉴, 로고 (`brand`) | 11.7:1 | 가능 |
| `#7E5593` | Purple Mid | 보조: 아이콘, 보조 링크, 눈썹 글씨 (`brand-light`) | 5.8:1 | 가능 |
| `#9775AA` | Lavender | 그래프, 장식 | 3.9:1 | **안 됨** (큰 글씨·아이콘만) |
| `#B499C1` | Lilac | 그래프, 포커스 링, 강조 테두리 | 2.5:1 | **안 됨** |
| `#D2BFDD` | Lilac Light | 선택된 칩 테두리 (`brand-line`), 진한 보라 배경 위 강조 글씨 (`brand-ink`, `#5F0080` 위 6.8:1) | 1.7:1 | 진한 배경 위에서만 |
| `#ECE8E2` | Ivory | 로고 등. 페이지 배경은 연한 회색에 연보라 기운을 아주 살짝 넣은 `#F8F7FA`를 써요 (`page`) | 1.2:1 | **안 됨** |

## 보라 단계 (`purple`)

Tailwind 기본 `blue-*` 자리를 이 단계로 바꿔요. 팔레트 6색 중 5색이 단계 안에 들어가고, 빈 칸은 사이 값으로 채웠어요.

| 단계 | HEX | 비고 |
| --- | --- | --- |
| 50 | `#FAF5FE` | 선택된 칩·메뉴 배경 (`brand-soft`) |
| 100 | `#F6EDFD` | 내 말풍선 배경, 포커스 링 바탕 |
| 200 | `#D2BFDD` | 팔레트 · `brand-line` |
| 300 | `#B499C1` | 팔레트 |
| 400 | `#9775AA` | 팔레트 |
| 500 | `#7E5593` | 팔레트 · `brand-light` |
| 600 | `#6E2D8A` | 사이 값 (흰 바탕 8.7:1) |
| 700 | `#5F0080` | 팔레트 · `brand` |
| 800 | `#4C0066` | 버튼 마우스 올렸을 때, 진한 배너 (`brand-deep`) |
| 900 | `#38004B` | 그림자 색 바탕 |
| 950 | `#240030` | 거의 안 씀 |

## 따뜻한 회색 (`slate`)

Tailwind 기본 `slate-*` 자리를 이 단계로 바꿔요. 글씨 회색은 노란 기운을 살짝 넣은 따뜻한 회색이에요.

| 단계 | HEX | 비고 |
| --- | --- | --- |
| 50 | `#F7F5F2` | 들어간 영역 (`sunken`) |
| 100 | `#F2F1F4` | 회색 배지 등 (`muted` 배경) |
| 200 | `#DDD8D0` | 연한 회색 배경 |
| 300 | `#C7C1B8` | 흐린 아이콘·장식 |
| 400 | `#A29C93` | 아이콘, 입력 안내 글씨(placeholder) |
| 500 | `#6B665F` | 흐린 글씨 (`ink-muted`), 페이지 배경 위 5.1:1 · 흰 바탕 5.7:1 |
| 600 | `#5D5852` | |
| 700 | `#4F4A45` | 보조 글씨 (`ink-sub`), 흰 바탕 8.8:1 |
| 800 | `#3A3632` | |
| 900 | `#26231F` | 본문 글씨 (`ink`), 페이지 배경 위 13.9:1 |
| 950 | `#171513` | |

## 화면 기본 색

| 용도 | HEX | Tailwind |
| --- | --- | --- |
| 페이지 배경 | `#F8F7FA` (연한 회색 + 아주 옅은 연보라, 흐린 글씨 5.3:1) | `bg-page` |
| 카드 | `#FFFFFF` · 테두리 `#D2BFDD` (모든 테두리·구분선 공통, 카드 안 옅은 줄은 `#EBDDF5`) | `surface` 클래스, `border-line` |
| 들어간 영역 (대화창 등) | `#F7F5F2` | `bg-sunken` |
| 본문 / 보조 / 흐린 글씨 | `#26231F` / `#4F4A45` / `#6B665F` | `text-ink` / `text-ink-sub` / `text-ink-muted` |
| 기본 버튼 / 마우스 올렸을 때 | `#5F0080` / `#4C0066`, 글씨 흰색 | `bg-primary` / `hover:bg-brand-deep` |
| 선택된 칩·메뉴 | 배경 `#FAF5FE`, 테두리 `#D2BFDD`, 글씨 `#5F0080` | `bg-brand-soft border-brand-line text-brand` |
| 카드 아래 띠·달력 요일 줄 / 마우스 올렸을 때 | `#FAF5FE` / `#F6EDFD` | `bg-purple-50` / `hover:bg-purple-100` |
| 포커스 링 | `#B499C1` | `ring-purple-300` |

- 흐린 글씨(`#6B665F`)는 흰 카드와 페이지 배경 어디에 올려도 4.5:1을 넘어요. 이보다 연한 회색(`slate-400` 이하)은 글씨에 쓰지 마세요.
- 연보라(`#9775AA`, `#B499C1`)는 흰 바탕에서 글씨로 읽기 어려워요. 글씨가 필요하면 `brand`나 `brand-light`를 써요.

## 판정 3상태

지원 가능 · 확인 전 · 지원 불가를 **초록 · 호박색 · 적갈색**으로 나눠요.

- 세 색은 색상 각도가 서로 크게 떨어져 있고(초록 ↔ 노랑 ↔ 빨강), 밝기도 달라서 한눈에 구분돼요.
- 셋 다 보라와 겹치지 않아요. 그래서 버튼·선택 메뉴(보라)와 판정 배지가 헷갈리지 않아요.
- 회색기를 빼고 맑게 뒀어요. 연한 배경도 회색 없이 맑은 색이라 보라 화면 위에서 탁해 보이지 않아요.
- **색만으로 구분하지 않아요.** 배지에는 항상 아이콘(✓ / ? / ✕)과 글자를 함께 써요. 색약인 사람도 구분할 수 있어요.

| 상태 | 글씨 | 배경 | 테두리 | 진한 색 | Tailwind |
| --- | --- | --- | --- | --- | --- |
| 지원 가능 · 충족 | `#166940` | `#EAF8F1` | `#B7E1CC` | `#2FA269` | `text-eligible bg-eligible-soft border-eligible-line` |
| 확인 전 · 정보 필요 · 직접 확인 | `#7A5803` | `#FEF7E4` | `#F5DEA3` | `#D89E0B` | `text-check bg-check-soft border-check-line` |
| 지원 불가 · 미충족 | `#A52B1D` | `#FCE8E6` | `#EDB1AB` | `#CE3C2C` | `text-ineligible bg-ineligible-soft border-ineligible-line` |

- 글씨 ↔ 배경 대비는 셋 다 5.5:1 이상이에요 (6.1 / 6.1 / 6.0).
- **진한 색(`-solid`)은 아이콘, 진행 막대, 그래프에 써요.** 진한 색을 배지 배경으로 채울 때는 이렇게 해요.
  - 지원 불가 `#CE3C2C`: 흰 글씨 (4.9:1)
  - 확인 전 `#D89E0B`: 본문색 `#26231F` 글씨 (6.6:1). 흰 글씨는 안 돼요.
  - 지원 가능 `#2FA269`: 흰 글씨가 3.2:1이라 채운 배지에는 쓰지 않아요. 연한 배지(`soft` 배경 + 글씨색)를 써요.

## 마감 임박도 (D-day 배지)

**판정 3색(초록·노랑·빨강)은 판정 전용이에요.** 마감은 보라 한 가지 색의 진하기로만 나타내요. 마감이 가까울수록 진해요. 그래서 카드 한 장에서 "무슨 색이냐"는 자격, "얼마나 진하냐"는 마감으로 읽혀요.

글씨는 모두 로고 보라, 테두리는 모두 `#D2BFDD`예요. 마감이 가까울수록 **바탕**이 진해요. 화면 범례에도 아래 구간 이름을 그대로 적어요.

| 구간 (범례 이름) | 바탕·테두리 | 글씨 | Tailwind |
| --- | --- | --- | --- |
| 3일 이내 (`urgent`) | `#EAD6F5` + 테두리 `#D2BFDD` | 로고 보라 `#5F0080` (8.6:1) | `bg-urgent-soft border-urgent-line text-urgent` |
| 7일 이내 (`soon`) | `#F2E5F9` + 테두리 `#D2BFDD` | 로고 보라 `#5F0080` (9.6:1) | `bg-soon-soft border-soon-line text-soon` |
| 30일 이내 (`normal`) | `#F9F3FC` + 테두리 `#D2BFDD` | 로고 보라 `#5F0080` (10.7:1) | `bg-normal-soft border-normal-line text-normal` |
| 한 달 이상 (`later`) | `#FFFFFF` + 테두리 `#D2BFDD` | 로고 보라 `#5F0080` (11.7:1) | `bg-later-soft border-later-line text-later` |
| 상시 (`rolling`) | 채우지 않음: 흰 바탕 + 테두리 `#D2BFDD` (마감 단계가 아니라서) | 보라 600 (8.7:1) | `bg-rolling-soft border-rolling-line text-rolling` |
| 마감 | 회색 `slate-100` | 회색 `slate-500` | `bg-slate-100 border-slate-200 text-slate-500` |

- 알림함의 "오늘·내일 마감" 아이콘도 `urgent`를 써요. 읽지 않은 알림 개수와 점은 `brand`예요.
- 마감과 상관없는 빨강(불이익 경고, 캘린더 일요일)은 판정 `ineligible` 색을 써요. `urgent`는 보라라서 빨강 대신 쓰면 안 돼요.

## CSS 변수

로그인 화면처럼 Tailwind 밖에서 `var(--sm-...)`로 쓰는 값이에요. 이름은 예전 코드에 맞춰 그대로 두고 값만 보라 팔레트로 바꿨어요 (`palette.ts`의 `cssVariables`).

| 변수 | 값 |
| --- | --- |
| `--sm-royal-blue` / `--sm-royal-blue-deep` / `--sm-royal-light-blue` | `#5F0080` / `#4C0066` / `#7E5593` |
| `--sm-royal-yellow` / `--sm-royal-orange` | `#D89E0B` / `#CE3C2C` |
| `--sm-dark-gray` / `--sm-gray` / `--sm-light-gray` | `#5D5852` / `#A29C93` / `#DDD8D0` |
| `--sm-blue-soft` / `--sm-blue-ring` | `#FAF5FE` / `#F6EDFD` |
| `--sm-page-gray` | `#F8F7FA` |
| `--sm-login-gradient` | `linear-gradient(135deg, #4C0066 0%, #5F0080 48%, #7E5593 100%)` |

## 글꼴

| 용도 | 글꼴 | 코드 |
| --- | --- | --- |
| 화면 제목(h1·h2), 큰 숫자(D-day) | 숙명눈꽃체 (SMU Snowflake) | h1·h2는 자동, 그 밖에는 `font-display` |
| 나머지 본문 | Pretendard | 기본값 (`font-sans`) |

- 숙명눈꽃체는 `frontend/public/fonts/`에 웹용(woff2, 한글 2,350자 + 영문)으로 들어 있어요. 400–500은 Regular, 600–900은 Bold 파일을 써요.
- Pretendard는 jsDelivr CDN에서 불러와요 (`frontend/index.html`).
- 제목 자간은 `-0.01em`이에요. 한글 줄바꿈은 `text-wrap-ko`(단어 단위)를 써요.

## 모양

| 항목 | 값 |
| --- | --- |
| 카드 | `surface` 클래스: `rounded-xl`(0.8rem), 흰 배경, `line` 테두리, `shadow-card` |
| 본문 안 카드 (그림자 없음) | `DetailCard`: `rounded-xl border bg-white`. 세부 공고·마이페이지 본문에 써요 |
| 카드 그림자 | `0 1px 3px rgba(56, 0, 75, 0.06), 0 8px 24px rgba(56, 0, 75, 0.04)` |
| 카드 안 구분선 | `divide-slate-100` (= 옅은 줄 `#EBDDF5`) |
| 배지 (판정·D-day·변경됨·검수 상태) | **`rounded-lg`**, 테두리 있음, `text-xs font-bold`, 아이콘 + 글자 |
| 완전히 둥근 것 (`rounded-full`) | 화면 전환 스위치, 프로필 메뉴 버튼, 관리자 대기열의 "알림 다시 보내기" 같은 알약 버튼만 |
| 버튼 | `rounded-lg`. 기본 `h-10`, 작은 버튼 `h-8 text-[13px]`, 주요 행동 `h-12 text-base` |
| 입력창 | `h-10 rounded-lg border-line`, 포커스 때 `border-brand ring-2 ring-brand-soft` (`components/admin/FormParts.tsx`의 `INPUT`) |
| 키보드 포커스 | `outline-2 outline-purple-300` (버튼은 `ring-primary`) |
| 최대 폭 | 1180px. 학생은 `Layout`, 관리자는 `PAGE_CONTAINER`, 좌우 여백 `px-4 sm:px-6`, 위아래 `py-8 sm:py-10` |
| 위 메뉴 바 | `h-16`, `sticky top-0`, `bg-white/95 backdrop-blur`, 아래 테두리. 학생·관리자 같음 |
| 눈썹 글씨(`.eyebrow`) | `text-xs`, 굵게, 대문자, 자간 0.12em, `brand-light` |

- 터치하기 쉬운 크기는 주요 버튼(`h-11`~`h-12`)과 필터 탭(`h-14`)에서 지켜요. 카드 안 작은 버튼(`h-8`~`h-9`)은 주변 여백까지 합쳐 누르기 쉽게 둬요.

## 화면 패턴

### 모든 화면 공통

| 부품 | 모양 | 코드 |
| --- | --- | --- |
| 화면 제목 | 눈썹 글씨(영어 대문자, 예: `SCHOLARSHIP DETAIL`, `MY PAGE`, `ADMIN · REVIEW QUEUE`) → `h1 text-3xl font-extrabold` → 설명 `text-sm text-slate-600`. 아래 여백 `mb-7`, 오른쪽에 행동 버튼 | `PageTitle` |
| 뒤로 가기 | 제목 위 `text-sm font-semibold text-slate-500` + 왼쪽 화살표, 마우스 올리면 `text-slate-900` | `PageTitle`의 `back` |
| 섹션 제목 | 숙명눈꽃체 `text-base font-bold text-ink`. 개수는 옆에 `text-primary` 굵게 (예: "자격 조건 3건") | `SectionTitle`, `Count` |
| 섹션 | 제목 줄(왼쪽 제목, 오른쪽 `text-sm text-slate-500` 안내) + 카드, 섹션 사이 `mb-9` | `DetailSection` |
| 접는 줄 | 왼쪽 굵은 제목, 오른쪽 `text-xs font-bold text-primary` "접기/펼치기", 마우스 올리면 `bg-purple-50` | `CollapsibleRow`, `CollapsibleCard` |
| 글자 링크 | `text-sm font-bold text-primary`, 바깥 링크는 ↗ 아이콘 | `TextLink` |
| 마우스 올렸을 때 | 카드·줄·메뉴 모두 `hover:bg-purple-50`. 회색 hover는 로그아웃처럼 덜 중요한 것만 | |

### 학생: 공고 카드 (`ScholarshipCard`)

맞춤 리스트·관심 공고·캘린더 오른쪽에서 같은 카드를 써요.

| 영역 | 모양 |
| --- | --- |
| 카드 | `surface`, `p-4 sm:p-5`, 세로 간격 `gap-3`. 마우스 올리면 `bg-purple-50` + `border-brand-line` |
| 1줄: 배지 | 왼쪽에 D-day → 판정 → 변경됨 순서. 배지는 모두 같은 폭 `h-7 w-[5.25rem]`라 카드끼리 줄이 맞아요. 오른쪽 끝에 알림 종·책갈피 아이콘 버튼 |
| 2줄: 제목 | `text-lg font-bold text-slate-900`, 단어 단위 줄바꿈. 그 아래 `text-xs font-semibold text-slate-500`로 "교내 · 성적" (출처 · 유형) |
| 3줄: 요약 | "지원 금액 │ 300만 원", "선발 규모 │ 5명". 라벨 `text-slate-500`, 세로 막대 `h-3 w-px bg-purple-300`, 값 `text-sm`. 높이를 고정해 카드 높이가 같아요 |
| 오른쪽 아래 | "상세 보기 ›" `text-sm font-bold text-primary`, 마우스 올리면 `bg-purple-100` |
| 누르는 곳 | 카드 어디를 눌러도 상세로 가요 (제목 링크를 카드 크기로 늘림). 알림·책갈피·아래 버튼은 `z-10`으로 그 위에 둬요 |
| 좁은 칸(`compact`) | 캘린더 오른쪽용. 배지 `h-6 w-[4.5rem] text-[11px]`, 제목 `text-sm`, 라벨 "금액·인원"으로 줄이고 "상세 보기"는 빼요 |

- **D-day 배지**는 숙명눈꽃체 `text-sm font-bold tabular-nums`, 색은 위 "마감 임박도" 표를 따라요.
- **판정 배지**(`StatusBadge`)는 아이콘(✓ / ! / ✕) + 글자, 색은 "판정 3상태" 표를 따라요.
- 카드 목록 위 필터: 연보라 테두리 `rounded-2xl border-purple-200 bg-page` 상자 안에 검색창(`h-11 rounded-xl`)·선택 상자, 아래에 탭. 탭은 `h-14`, 선택되면 굵은 글씨 + 3px 밑줄. 판정 탭의 밑줄은 판정 진한 색(`-solid`), 나머지는 `primary`예요 (`FilterPanel`, `FilterTabs`).

### 학생: 세부 공고 (`pages/ScholarshipDetail`)

| 영역 | 모양 |
| --- | --- |
| 틀 | 데스크톱: 왼쪽 본문(`flex-1`) + 오른쪽 요약 칸(`w-[24rem]`, 간격 `gap-6`). 모바일: 요약이 위로 |
| 제목 | `PageTitle`: 눈썹 `SCHOLARSHIP DETAIL`, 공고명, 설명 "기관 · 교내 · 성적 장학금" |
| 오른쪽 요약 카드 | `surface p-5`, `lg:sticky lg:top-24`로 스크롤해도 따라와요. 머리에 "장학금 요약" + 지원 상태·알림·책갈피 |
| 요약 항목 | 2열 `dl` (`grid-cols-[4.5rem_1fr]`, `text-sm leading-6`). 라벨 `font-medium text-slate-600`, 값 `font-bold text-slate-900`. 정보가 없으면 "문의 필요"를 `text-slate-500`로. 마감 옆 "n일 남음"은 `text-xs font-bold text-primary` |
| 요약 버튼 | 세로로 두 개 `h-12 text-base`: "AI 자격 진단"(보라 채움) → "지원 준비"(테두리). 아래에 "정보 확인 날짜" `text-[13px] text-slate-500` 가운데 |
| 상담 창을 열면 | 요약 카드를 한 줄로 접고("장학금 요약 · 12월 11일 · 3일 남음"), 남은 높이를 상담 창이 채워요 |
| 본문 섹션 순서 | 자격 조건 → 기타 확인 사항 → 제출 서류 → 지원 양식 → 받은 뒤 지킬 것 → 공고 내용 |
| 자격 조건 | 섹션 제목 옆에 판정 배지, 오른쪽에 "6개 중 4개 충족". 한 카드 안에 줄마다 조건 하나 (`divide-y`) |
| 조건 한 줄 (`DetailItem`) | 왼쪽 아이콘 칸(`w-6`): 충족 ✓ `text-eligible`, 확인 전 ? `text-check`, 미충족 ✕ `text-ineligible`, 참고 – `text-slate-500`, 우대 ★. 제목 `text-[17px] font-bold`, 옆에 보라 세로 막대 + "내 정보: 3.8"(충족이면 `text-eligible`). 아래 근거 `text-sm text-slate-600` + 원문 쪽수 링크 |
| 줄 순서 | 미충족 → 정보 필요 → 직접 확인 → 충족 → 우대·참고. 손볼 것을 위로 올려요 |
| 직접 확인 버튼 | `h-9 rounded-lg border text-sm font-bold`. 누르기 전 호박색(`check`), 누른 뒤 충족이면 초록, 해당이면 적갈색 |
| 제출 서류 | 필수/선택 카드를 나누고, 카드 안은 "12월 5일까지 발급"처럼 날짜별 묶음. 묶음 제목 `text-[13px] font-bold text-purple-600` + 시계 아이콘. 줄 오른쪽에 "양식"·"발급처" 링크 |
| 공고 내용 | `DetailCard` 안 `text-sm leading-7 text-slate-700`, 줄바꿈 그대로 |
| 맨 아래 | 위 테두리 + 오른쪽 "맨 위로" `text-sm font-semibold text-slate-500` |

### 학생: 마이페이지 (`pages/Profile`)

| 영역 | 모양 |
| --- | --- |
| 제목 | `PageTitle`: 눈썹 `MY PAGE`, "마이페이지" |
| 학생 카드 | `rounded-xl border bg-white px-4 py-6` 한 줄: 보라 채운 네모 아이콘(`h-12 w-12 rounded-xl bg-primary`, 흰 학사모) → 이름(섹션 제목 글꼴) + 학번 `text-xs text-slate-600` → 오른쪽 "로그아웃" |
| 탭 | 회색 홈(`rounded-xl bg-slate-100 p-1`) 안 세 칸 "학생 정보 · 마스터 자소서·이력 · 알림". 선택 칸은 `bg-white text-primary shadow-sm`, 나머지 `text-slate-500`. 높이 `h-10`, 아이콘 + 글자. 주소 `?tab=`로 바로 열려요 |
| 학생 정보 | `DetailSection` 하나 + `DetailCard` 안에 접는 줄 5개(학적·성적, 경제 상황·기존 지원, 지역·기본 자격, 특수 자격, 취업·재직·활동). 줄 제목 앞에 보라 아이콘 |
| 항목 | 펼치면 `grid sm:grid-cols-2 lg:grid-cols-3`. 라벨 `text-sm font-medium text-slate-500`, 값 `text-sm font-semibold text-ink-sub`. 포털에서 온 항목은 라벨 옆 자물쇠 아이콘(`text-slate-400`), "미입력"은 `text-check` |
| 보조 버튼 | 테두리 작은 버튼 `h-8 px-3.5 text-[13px] border-purple-200 text-primary` ("포털 정보 가져오기", "로그아웃", "수정"). "모두 펼치기"는 글자 링크 |
| 고칠 때 | 섹션 오른쪽 아래 "수정" → 같은 자리에서 입력창으로 바뀌고 "취소 · 저장" |
| 자료 탭 | 마스터 자소서·이력 자료도 같은 `DetailSection` + 접는 줄 카드 |

### 관리자 화면 (`pages/Admin`)

| 영역 | 모양 |
| --- | --- |
| 위 메뉴 바 | 학생 메뉴 바와 같은 틀. 로고 옆 `bg-brand-deep` 흰 글씨 "관리자" 꼬리표(`rounded-md text-[11px]`), 메뉴는 하나("공고 검수"), 선택되면 2px 보라 밑줄 |
| 오른쪽 | 화면 전환 스위치("관리자 화면 / 학생 화면", `rounded-full`, 선택 칸 `bg-purple-100 ring-purple-200`) + 관리자 메뉴 |
| 제목 | 학생과 같은 `PageTitle`. 눈썹 `ADMIN · REVIEW QUEUE` 등. 학생 화면과 오가도 제목 위치가 그대로예요 |
| 검수 대기열 | 학생 목록과 같은 필터 상자 + 탭(전체·임시저장·학생 공개·학생 숨김). 탭 밑줄은 학생 공개 = 초록, 학생 숨김 = 호박, 임시저장 = 회색 |
| 대기열 목록 | 카드가 아니라 **표 같은 줄 목록**: `surface divide-y divide-purple-100` 안에 줄마다 상태 배지(`w-20`) → 공고명(굵게) + "교내 · 마감일" `text-xs text-slate-500` → 오른쪽 "마지막 확인" 날짜 → › |
| 검수 상태 배지 | `ReviewStateBadge`: 학생 공개 = 판정 초록, 학생 숨김 = 판정 호박, 임시저장 = 회색(`slate-50` 바탕, `slate-300` 테두리) |
| 편집 화면 | `DETAIL_GRID`: 왼쪽 접는 섹션들 + 오른쪽 `360px` 칸(공개·숨기기·삭제 버튼, 바뀐 내용). 섹션은 `surface` 카드에 제목 줄을 눌러 접고, 위에 "모두 펼치기" |
| 입력 | 라벨 `text-xs font-bold text-slate-600`, 필수 `*`는 `text-ineligible`, 도움말 `text-[11px] text-slate-400`. 입력창은 `INPUT`·`TEXTAREA` |
| 위험한 버튼 | 삭제: 테두리 버튼 `border-ineligible-line text-ineligible hover:bg-ineligible-soft`. 숨기기: 같은 모양에 `check` 색. 누르면 한 번 더 확인 |

- 관리자 화면은 학생 화면과 **같은 부품**(`PageTitle`, `SectionTitle`, `surface`, `Button`)을 써요. 관리자만의 색은 "관리자" 꼬리표의 `brand-deep` 하나예요.
- 관리자의 "학생 화면"(`/admin/preview`)은 학생 카드·세부 공고를 그대로 쓰고 판정 배지만 빼요.

## 로고·파비콘

로고와 파비콘은 `frontend/public/brand/`에 SVG로 들어 있어요.

| 파일 | 쓰는 곳 |
| --- | --- |
| `snow-logo-horizontal.svg` | 학생·관리자 위 메뉴 바 (`h-11`) |
| `snow-logo-horizontal-white.svg` 등 | 진한 배경(로그인 그라데이션) 위 |
| `snow-icon.svg` | 파비콘 (`index.html`), `theme-color`는 `#5F0080` |

- 로고 색은 팔레트 6색 안에서만 골라요. 진한 배경 위에는 흰색 버전을 써요.
- 버전(color · white · black · light-gray · monochrome)이 따로 있어요. 배경에 맞는 파일을 골라요.

## 색을 바꾸거나 더할 때

1. `frontend/src/lib/palette.ts`에 이름을 붙여 고치거나 더해요. Tailwind 색 이름과 CSS 변수는 여기서 자동으로 만들어져요.
2. 이 문서의 표도 같이 고쳐요 (대비값 포함).
3. 화면 코드에 `#hex`가 들어가지 않았는지 확인해요: `grep -rn "#[0-9A-Fa-f]\{6\}" frontend/src --include=*.tsx`
4. 예전 `blue-*` 클래스는 `purple` 단계로 이어져 있어 깨지지 않지만, 새 코드는 `purple-*`이나 `brand`를 써요.
