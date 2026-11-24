/**
 * SSA 색 팔레트 (숙명여대 공식 색상 기준) — 색은 이 파일에서만 정한다.
 *
 * - tailwind.config.ts가 이 파일을 읽어 Tailwind 색 이름(bg-brand, text-eligible 등)과
 *   CSS 변수(--sm-royal-blue 등)를 만든다. 화면 코드에 #hex를 직접 쓰지 말고 아래 이름을 쓴다.
 * - PPT·Canva·그래프도 같은 값을 쓴다. 표로 보려면 docs/design/palette.md
 * - 공식 색상 출처: 숙명여자대학교 UI 가이드 (PANTONE 번호는 인쇄용, 화면은 HEX)
 */

/** 숙명여대 공식 색상 (UI 가이드 원본 값, 바꾸지 않음) */
export const sookmyung = {
  royalBlue: "#003DA5", // 메인 · PANTONE 287C
  royalBlueDeep: "#003B7F", // 메인 진한 톤 (로그인 배경 그라데이션 시작)
  royalLightBlue: "#0072CE", // 보조 · PANTONE 285C
  royalYellow: "#FFB81C", // 포인트 · PANTONE 7549C
  royalOrange: "#E57200", // 포인트 · PANTONE 152C
  darkGray: "#63666A", // Cool Gray 10C
  gray: "#97999B", // Cool Gray 7C
  lightGray: "#D9D9D6", // Cool Gray 1C
  gold: "#85754E", // PANTONE 871C (금색 대용)
  silver: "#8A8D8F", // PANTONE 877C (은색 대용)
} as const;

/**
 * Tailwind 기본 blue·slate를 숙명 색으로 바꾼 단계별 색.
 * 기존 코드의 bg-blue-50, text-slate-500 같은 클래스가 자동으로 숙명 색이 된다.
 * 700 = Royal Blue, 500 = Royal Light Blue / slate는 Cool Gray 계열
 */
export const blue = {
  50: "#EEF4FB",
  100: "#DCE8F7",
  200: "#B6D0EE",
  300: "#86B2E2",
  400: "#4A8FD6",
  500: sookmyung.royalLightBlue,
  600: "#0056B8",
  700: sookmyung.royalBlue,
  800: sookmyung.royalBlueDeep,
  900: "#002A5C",
  950: "#001A3D",
} as const;

export const slate = {
  50: "#F6F7F7",
  100: "#EDEEEE",
  200: sookmyung.lightGray,
  300: "#C4C6C5",
  400: sookmyung.gray,
  500: "#75787B", // 흰 바탕 본문 보조 글씨 최소값 (명도 대비 4.5:1)
  600: sookmyung.darkGray,
  700: "#53565A",
  800: "#3B3E42",
  900: "#24272B",
  950: "#16181B",
} as const;

/** 판정 3상태 색. PPT와 같음: 지원 가능 = Light Blue, 확인 필요 = Yellow, 미충족 = Orange */
export const status = {
  eligible: { DEFAULT: "#0059A8", solid: sookmyung.royalLightBlue, soft: "#E9F2FB", line: "#B3D3F0" },
  check: { DEFAULT: "#7A5200", solid: sookmyung.royalYellow, soft: "#FFF5DB", line: "#FFD98A" },
  ineligible: { DEFAULT: "#A34E00", solid: sookmyung.royalOrange, soft: "#FDEEDF", line: "#F5C293" },
} as const;

/**
 * 마감 임박도 색 (D-day 배지). 숙명 팔레트와 어울리게 채도를 맞춘 값
 * - urgent: D-DAY ~ D-3, Royal Orange를 빨간 쪽으로 옮긴 색 (진하게 채움)
 * - soon: D-4 ~ D-7, Royal Orange 계열
 * - rolling: 상시 모집, Royal Light Blue와 명도를 맞춘 청록빛 초록
 * D-8 이후는 brand(Royal Blue), 마감은 slate(Cool Gray)
 */
export const deadline = {
  urgent: { DEFAULT: "#B42A1E", solid: "#E0685A", soft: "#FCEBE8", line: "#F1B9B0" },
  soon: { DEFAULT: status.ineligible.DEFAULT, solid: sookmyung.royalOrange, soft: status.ineligible.soft, line: status.ineligible.line },
  rolling: { DEFAULT: "#1D6B57", solid: "#2E8A70", soft: "#E5F3EE", line: "#A8D5C6" },
} as const;

/** 화면에서 쓰는 역할별 색 */
export const brand = {
  DEFAULT: sookmyung.royalBlue, // 버튼, 링크, 선택된 메뉴
  deep: sookmyung.royalBlueDeep, // 버튼 마우스 올렸을 때, 진한 배너
  light: sookmyung.royalLightBlue,
  soft: blue[50], // 선택된 칩·메뉴 배경
  line: blue[200], // 선택된 칩 테두리
  ink: blue[100], // 진한 배경 위 강조 글씨
} as const;

export const surface = {
  page: "#F3F4F5", // 페이지 배경
  card: "#FFFFFF",
  sunken: slate[50], // 대화 영역처럼 한 단계 들어간 곳
  line: "#E1E2E0", // 카드 테두리
} as const;

export const text = {
  DEFAULT: slate[900], // 본문
  sub: slate[700], // 보조 설명
  muted: slate[500], // 흐린 글씨 (캡션)
} as const;

/** CSS 변수: 로그인 화면처럼 Tailwind 밖에서 var(--sm-...)로 쓰는 값 */
export const cssVariables: Record<string, string> = {
  "--sm-royal-blue": sookmyung.royalBlue,
  "--sm-royal-blue-deep": sookmyung.royalBlueDeep,
  "--sm-royal-light-blue": sookmyung.royalLightBlue,
  "--sm-royal-yellow": sookmyung.royalYellow,
  "--sm-royal-orange": sookmyung.royalOrange,
  "--sm-dark-gray": sookmyung.darkGray,
  "--sm-gray": sookmyung.gray,
  "--sm-light-gray": sookmyung.lightGray,
  "--sm-gold": sookmyung.gold,
  "--sm-silver": sookmyung.silver,
  "--sm-blue-soft": blue[50],
  "--sm-blue-ring": blue[100],
  "--sm-page-gray": surface.page,
  "--sm-login-gradient": `linear-gradient(135deg, ${sookmyung.royalBlueDeep} 0%, ${sookmyung.royalBlue} 48%, ${sookmyung.royalLightBlue} 100%)`,
};
