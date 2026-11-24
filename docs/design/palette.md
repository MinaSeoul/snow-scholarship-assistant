# SSA 색과 글꼴

웹·PPT·Canva·그래프 모두 아래 값을 써요. **색은 코드 한 곳(`frontend/src/lib/palette.ts`)에서만 정하고**, Tailwind 색 이름과 CSS 변수는 그 파일에서 자동으로 만들어져요.

## 숙명여대 공식 색상

| 이름 | HEX | PANTONE | 쓰는 곳 |
| --- | --- | --- | --- |
| Royal Blue | `#003DA5` | 287C | 메인: 버튼, 링크, 선택된 메뉴 (`brand`) |
| Royal Blue 진한 톤 | `#003B7F` | — | 진한 배너, 버튼 마우스 올렸을 때 (`brand-deep`) |
| Royal Light Blue | `#0072CE` | 285C | 보조, 지원 가능 (`brand-light`, `eligible-solid`) |
| Royal Yellow | `#FFB81C` | 7549C | 포인트, 확인 필요 (`check-solid`) |
| Royal Orange | `#E57200` | 152C | 포인트, 미충족 (`ineligible-solid`) |
| Dark Gray | `#63666A` | Cool Gray 10C | 보조 글씨 (`slate-600`) |
| Gray | `#97999B` | Cool Gray 7C | 아이콘, 입력 안내 글씨 (`slate-400`) |
| Light Gray | `#D9D9D6` | Cool Gray 1C | 구분선 (`slate-200`) |
| Gold / Silver | `#85754E` / `#8A8D8F` | 871C / 877C | 거의 안 씀 |

## 판정 3상태 (PPT와 같음)

| 상태 | 글씨 | 배경 | 테두리 | 진한 색 | Tailwind |
| --- | --- | --- | --- | --- | --- |
| 지원 가능 · 충족 | `#0059A8` | `#E9F2FB` | `#B3D3F0` | `#0072CE` | `text-eligible bg-eligible-soft border-eligible-line` |
| 확인 필요 · 정보 필요 · 직접 확인 | `#7A5200` | `#FFF5DB` | `#FFD98A` | `#FFB81C` | `text-check bg-check-soft border-check-line` |
| 미충족 | `#A34E00` | `#FDEEDF` | `#F5C293` | `#E57200` | `text-ineligible bg-ineligible-soft border-ineligible-line` |

노란색·주황색 글씨는 흰 바탕에서 잘 안 읽혀서, 글씨는 진하게 낮춘 값을 쓰고 원래 색은 배경·아이콘·막대에만 써요.

## 화면 기본 색

| 용도 | HEX | Tailwind |
| --- | --- | --- |
| 페이지 배경 | `#F3F4F5` | `bg-page` |
| 카드 | `#FFFFFF` · 테두리 `#E1E2E0` | `surface` 클래스, `border-line` |
| 들어간 영역 (대화창 등) | `#F6F7F7` | `bg-sunken` |
| 본문 / 보조 / 흐린 글씨 | `#24272B` / `#53565A` / `#75787B` | `text-ink` / `text-ink-sub` / `text-ink-muted` |

- Tailwind 기본 `blue-*`, `slate-*`도 숙명 Royal Blue·Cool Gray 단계로 바꿔 두었어요. 그래도 새 코드는 위 이름(`brand`, `ink` 등)을 쓰는 게 좋아요.
- **화면 코드에 `#hex`를 직접 쓰지 마세요.** 새 색이 필요하면 `palette.ts`에 이름을 붙여 추가해요.

## 글꼴

| 용도 | 글꼴 | 코드 |
| --- | --- | --- |
| 화면 제목(h1·h2), 큰 숫자(D-day) | 숙명눈꽃체 (SMU Snowflake) | h1·h2는 자동, 그 밖에는 `font-display` |
| 나머지 본문 | Pretendard | 기본값 (`font-sans`) |

- 숙명눈꽃체는 `frontend/public/fonts/`에 웹용(woff2, 한글 2,350자 + 영문)으로 넣어 두었어요. 원본은 숙명여대 전용서체예요.
- Pretendard는 jsDelivr CDN에서 불러와요 (`frontend/index.html`).
- PPT·Canva에서는 제목·18pt 이상에 숙명눈꽃체, 나머지에 Pretendard를 써요.
