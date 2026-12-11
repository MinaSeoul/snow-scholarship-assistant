# SSA 디자인 가이드 (웹)

SSA 웹 화면의 색, 글꼴, 모양을 정리한 문서예요. **웹에만 적용해요.** PPT·Canva·발표용 그래프는 지금처럼 숙명여대 공식 색([docs/design/palette.md](docs/design/palette.md))을 써요.

- 메인 색은 보라 팔레트예요. 페이지 배경은 연보라 기운이 아주 옅게 도는 연한 회색이고, 글씨 회색은 따뜻한 쪽으로 옮기고, 테두리는 연보라로 통일했어요.
- 글꼴은 그대로예요. 제목은 숙명눈꽃체, 본문은 Pretendard를 써요.
- **색은 코드 한 곳(`frontend/src/lib/palette.ts`)에서만 정해요.** Tailwind 색 이름과 CSS 변수는 그 파일에서 자동으로 만들어져요.
- **화면 코드에 `#hex`를 직접 쓰지 마세요.** 새 색이 필요하면 `palette.ts`에 이름을 붙여 추가하고 이 문서에도 적어요.
- 대비값은 WCAG 기준이에요. 본문 글씨는 4.5:1 이상, 큰 글씨와 아이콘은 3:1 이상이어야 해요.

> 아직 코드에는 반영하지 않았어요. 지금 앱은 숙명 Royal Blue 색이에요. 옮기는 순서는 맨 아래 "코드로 옮길 때"를 봐요.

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
| 마감 | 연보라 `#FAF5FE` | 보라 500 `#7E5593` | `bg-purple-50 border-purple-200 text-purple-500` |

- 알림함의 "오늘·내일 마감" 아이콘도 `urgent`를 써요. 읽지 않은 알림 개수와 점은 `brand`예요.
- 마감과 상관없는 빨강(불이익 경고, 캘린더 일요일)은 판정 `ineligible` 색을 써요. `urgent`는 보라라서 빨강 대신 쓰면 안 돼요.

## CSS 변수

로그인 화면처럼 Tailwind 밖에서 `var(--sm-...)`로 쓰는 값이에요. 이름은 기존 코드와 맞추려고 그대로 두고 값만 바꿔요.

| 변수 | 지금 값 | 바꿀 값 |
| --- | --- | --- |
| `--sm-royal-blue` | `#003DA5` | `#5F0080` |
| `--sm-royal-blue-deep` | `#003B7F` | `#4C0066` |
| `--sm-royal-light-blue` | `#0072CE` | `#7E5593` |
| `--sm-royal-yellow` | `#FFB81C` | `#D89E0B` |
| `--sm-royal-orange` | `#E57200` | `#CE3C2C` |
| `--sm-dark-gray` / `--sm-gray` / `--sm-light-gray` | Cool Gray | `#5D5852` / `#A29C93` / `#DDD8D0` |
| `--sm-blue-soft` / `--sm-blue-ring` | `#EEF4FB` / `#DCE8F7` | `#FAF5FE` / `#F6EDFD` |
| `--sm-page-gray` | `#F3F4F5` | `#F8F7FA` |
| `--sm-login-gradient` | 파랑 그라데이션 | `linear-gradient(135deg, #4C0066 0%, #5F0080 48%, #7E5593 100%)` |

`--sm-gold`, `--sm-silver`는 웹에서 쓰지 않아요. 지워도 돼요.

## 글꼴 (변경 없음)

| 용도 | 글꼴 | 코드 |
| --- | --- | --- |
| 화면 제목(h1·h2), 큰 숫자(D-day) | 숙명눈꽃체 (SMU Snowflake) | h1·h2는 자동, 그 밖에는 `font-display` |
| 나머지 본문 | Pretendard | 기본값 (`font-sans`) |

- 숙명눈꽃체는 `frontend/public/fonts/`에 웹용(woff2, 한글 2,350자 + 영문)으로 들어 있어요. 400–500은 Regular, 600–900은 Bold 파일을 써요.
- Pretendard는 jsDelivr CDN에서 불러와요 (`frontend/index.html`).
- 제목 자간은 `-0.01em`이에요. 한글 줄바꿈은 `text-wrap-ko`(단어 단위)를 써요.

## 모양 (변경 없음)

| 항목 | 값 |
| --- | --- |
| 카드 | `rounded-xl`(0.8rem), 흰 배경, `line` 테두리, `shadow-card` |
| 카드 그림자 | `0 1px 3px rgba(56, 0, 75, 0.06), 0 8px 24px rgba(56, 0, 75, 0.04)` (파랑 기운 → 보라 기운으로만 바꿈) |
| 배지·칩 | 완전히 둥글게 (`rounded-full`) |
| 버튼·입력창 높이 | 최소 44px (터치하기 쉬운 크기) |
| 최대 폭 | 1180px (`Layout`) |
| 눈썹 글씨(`.eyebrow`) | `text-xs`, 굵게, 대문자, 자간 0.12em, `brand-light` |

## 로고·파비콘

**로고는 새로 만들어 넣어요.** 지금 파일(`frontend/public/brand/ssa-logo-web.png`, `ssa-logo-square.png`)은 파란색이라 새 로고로 바꿔요. 파비콘도 새 로고에 맞춰 보라 팔레트로 바꿔요.

**로고**

| 종류 | 쓰는 곳 | 색 |
| --- | --- | --- |
| 가로형 (심볼 + 글자) | 헤더(`Header.tsx`), 로그인 화면 오른쪽 | 흰·밝은 바탕 위: 심볼·글자 `#5F0080`, 보조 글자 `#7E5593` |
| 정사각형 (심볼만) | 로그인 화면 왼쪽, 파비콘 바탕 | 보라 바탕(`#5F0080`) 위: 심볼 흰색 또는 `#ECE8E2` |

- 로고 색은 팔레트 6색 안에서만 골라요. 연보라(`#B499C1`, `#D2BFDD`)는 진한 보라 바탕 위 강조에만 써요.
- 진한 배경(로그인 그라데이션) 위에는 흰색 버전을 써요. 버전은 두 가지(보라 / 흰색)를 준비해요.
- 헤더 높이 기준 44px(`h-11`)에서 글자가 읽혀야 해요. 가는 선이 많으면 작은 크기에서 뭉개져요.
- 파일은 가능하면 SVG로 넣어요. PNG면 2배 크기로 만들어요.

**파비콘**

| 파일 | 크기 | 모양 |
| --- | --- | --- |
| `favicon.svg` | 벡터 | `#5F0080` 둥근 사각형 바탕 + 흰 심볼 |
| `favicon-32.png` | 32×32 | 위와 같음 (SVG를 못 읽는 브라우저용) |
| `apple-touch-icon.png` | 180×180 | `#5F0080` 꽉 찬 바탕 + 흰 심볼, 투명 부분 없이 (iOS가 모서리를 알아서 깎아요) |

- 바탕을 보라로 채우는 이유: 브라우저 탭이 밝은 테마든 어두운 테마든 잘 보여요. 투명 바탕에 보라 심볼만 두면 어두운 탭에서 안 보여요.
- 16px에서도 알아볼 수 있게 심볼만 넣고 글자는 빼요.
- `index.html`의 `theme-color`도 `#003da5` → `#5F0080`으로 바꿔요 (모바일 주소창 색).

## 코드로 옮길 때

1. `frontend/src/lib/palette.ts`
   - `sookmyung` 객체를 웹용 `palette`(보라 6색)로 바꾸기. 숙명 공식 색은 PPT 문서에만 남겨요.
   - `blue` → `purple` 단계, `slate` → 따뜻한 회색 단계로 값 교체. 기존 `bg-blue-50`, `text-slate-500` 클래스가 깨지지 않게 `blue`라는 이름에도 `purple` 단계를 그대로 넣어 둬요.
   - `brand`, `status`, `deadline`, `surface`, `text`, `cssVariables` 값을 이 문서 표대로 교체. `deadline`은 `status` 값을 가리키게 해요.
2. `frontend/tailwind.config.ts`: "숙명 Royal Blue·Cool Gray" 주석과 `boxShadow.card` 색 수정.
3. 화면 코드에서 `#hex`나 `blue-*`를 직접 쓴 곳이 남았는지 찾아 정리 (`grep -rn "#[0-9A-Fa-f]\{6\}" frontend/src`).
4. `docs/design/palette.md`와 `docs/design/README.md` 맨 위에 "웹 색은 DESIGN.md를 따라요" 링크 달기. palette.md는 PPT·Canva용으로 남겨요.
5. 새 로고·파비콘 파일을 `frontend/public/brand/`에 넣고 연결하기: `index.html`(`icon`, `apple-touch-icon`, `theme-color`), `Header.tsx`, `PortalLogin/index.tsx`. 옛 파란 로고 PNG는 지워요.
