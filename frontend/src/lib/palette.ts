/**
 * SSA 웹 색 팔레트 (보라 팔레트) — 색은 이 파일에서만 정한다.
 *
 * - 기준 문서: 저장소 루트 DESIGN.md (표·대비값·쓰는 곳)
 * - tailwind.config.ts가 이 파일을 읽어 Tailwind 색 이름(bg-brand, text-eligible 등)과
 *   CSS 변수(--sm-royal-blue 등)를 만든다. 화면 코드에 #hex를 직접 쓰지 말고 아래 이름을 쓴다.
 * - 웹 전용. PPT·Canva는 숙명여대 공식 색(docs/design/palette.md)을 그대로 쓴다.
 */

/** 브랜드 팔레트 6색 (원본 값, 바꾸지 않음) */
export const palette = {
  purple: "#5F0080", // 메인: 버튼, 링크, 선택된 메뉴
  purpleMid: "#7E5593", // 보조: 아이콘, 보조 링크 (흰 바탕 5.8:1)
  lavender: "#9775AA", // 그래프·장식 전용 (글씨 금지)
  lilac: "#B499C1", // 그래프, 포커스 링 (글씨 금지)
  lilacLight: "#D2BFDD", // 선택된 칩 테두리, 진한 보라 위 강조 글씨
  ivory: "#ECE8E2", // 원본 아이보리 (로고 등). 페이지 배경은 아래 pageBg (연한 회색)
} as const;

/** 페이지 배경: 연한 회색에 연보라 기운을 아주 살짝 넣은 값 (흐린 글씨 5.1:1) */
export const pageBg = "#F2F1F4";

/** 보라 단계. 200~700 중 5칸이 팔레트 원본 값 */
export const purple = {
  50: "#F7F3F9",
  100: "#EDE5F2",
  200: palette.lilacLight,
  300: palette.lilac,
  400: palette.lavender,
  500: palette.purpleMid,
  600: "#6E2D8A",
  700: palette.purple,
  800: "#4C0066",
  900: "#38004B",
  950: "#240030",
} as const;

/**
 * Tailwind 기본 blue 자리에도 보라 단계를 넣는다.
 * 기존 코드의 bg-blue-50, text-blue-700 같은 클래스가 자동으로 보라가 된다. 새 코드는 purple-* 또는 brand를 쓴다.
 */
export const blue = purple;

/** 따뜻한 회색 (Tailwind slate 자리). 글씨·테두리용, 노란 기운을 살짝 넣음 */
export const slate = {
  50: "#F7F5F2",
  100: pageBg,
  200: "#DDD8D0",
  300: "#C7C1B8",
  400: "#A29C93",
  500: "#6B665F", // 흐린 글씨 최소값 (페이지 배경 위 5.1:1, 흰 바탕 5.7:1)
  600: "#5D5852",
  700: "#4F4A45",
  800: "#3A3632",
  900: "#26231F",
  950: "#171513",
} as const;

/** 판정 3상태: 지원 가능 = 초록, 확인 필요 = 호박색, 미충족 = 적갈색. 배지에는 아이콘을 함께 쓴다 */
export const status = {
  eligible: { DEFAULT: "#1E6B4F", solid: "#3A8F6E", soft: "#E6F2EC", line: "#B5D9C7" },
  check: { DEFAULT: "#7A5600", solid: "#E0A82E", soft: "#FBF1D9", line: "#EDD08A" },
  ineligible: { DEFAULT: "#A3372B", solid: "#B23A2D", soft: "#FBE9E5", line: "#EDB8AE" },
} as const;

/**
 * 마감 임박도 색 (D-day 배지). 판정 3색을 다시 쓴다.
 * - urgent: D-DAY ~ D-3, 미충족 진한 색 채움 + 흰 글씨
 * - soon: D-4 ~ D-7, 확인 필요
 * - rolling: 상시 모집, 지원 가능
 * D-8 이후는 brand, 마감은 slate
 */
export const deadline = {
  urgent: status.ineligible,
  soon: status.check,
  rolling: status.eligible,
} as const;

/** 화면에서 쓰는 역할별 색 */
export const brand = {
  DEFAULT: purple[700], // 버튼, 링크, 선택된 메뉴
  deep: purple[800], // 버튼 마우스 올렸을 때, 진한 배너
  light: purple[500], // 보조 링크, 눈썹 글씨
  soft: purple[50], // 선택된 칩·메뉴 배경
  line: purple[200], // 선택된 칩 테두리
  ink: purple[200], // 진한 보라 배경 위 강조 글씨
} as const;

export const surface = {
  page: pageBg, // 페이지 배경
  card: "#FFFFFF",
  sunken: slate[50], // 대화 영역처럼 한 단계 들어간 곳
  line: slate[200], // 카드 테두리
} as const;

export const text = {
  DEFAULT: slate[900], // 본문
  sub: slate[700], // 보조 설명
  muted: slate[500], // 흐린 글씨 (캡션)
} as const;

/** 카드 그림자 바탕색 (purple-900) */
export const shadowCard = "0 1px 3px rgba(56, 0, 75, 0.06), 0 8px 24px rgba(56, 0, 75, 0.04)";

/**
 * CSS 변수: 로그인 화면처럼 Tailwind 밖에서 var(--sm-...)로 쓰는 값.
 * 이름은 기존 코드와 맞추려고 그대로 두고 값만 보라 팔레트로 바꿨다.
 */
export const cssVariables: Record<string, string> = {
  "--sm-royal-blue": brand.DEFAULT,
  "--sm-royal-blue-deep": brand.deep,
  "--sm-royal-light-blue": brand.light,
  "--sm-royal-yellow": status.check.solid,
  "--sm-royal-orange": status.ineligible.solid,
  "--sm-dark-gray": slate[600],
  "--sm-gray": slate[400],
  "--sm-light-gray": slate[200],
  "--sm-blue-soft": purple[50],
  "--sm-blue-ring": purple[100],
  "--sm-page-gray": surface.page,
  "--sm-login-gradient": `linear-gradient(135deg, ${purple[800]} 0%, ${purple[700]} 48%, ${purple[500]} 100%)`,
};
