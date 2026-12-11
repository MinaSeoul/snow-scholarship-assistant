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

/** 페이지 배경: 연한 회색에 연보라 기운을 아주 살짝 넣은 값 (흐린 글씨 5.3:1) */
export const pageBg = "#F8F7FA";

/** 보라 단계. 200~700 중 5칸이 팔레트 원본 값 */
export const purple = {
  50: "#FAF5FE",
  100: "#F6EDFD",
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
  100: "#F2F1F4",
  200: "#DDD8D0",
  300: "#C7C1B8",
  400: "#A29C93",
  500: "#6B665F", // 흐린 글씨 최소값 (페이지 배경 위 5.3:1, 흰 바탕 5.7:1)
  600: "#5D5852",
  700: "#4F4A45",
  800: "#3A3632",
  900: "#26231F",
  950: "#171513",
} as const;

/**
 * 판정 3상태: 지원 가능 = 초록, 확인 전 = 노랑(호박), 지원 불가 = 빨강.
 * 회색기 없이 맑은 색으로 두고, 글씨색은 연한 배경 위 6:1 이상으로 맞췄다. 배지에는 아이콘을 함께 쓴다. 대비값은 DESIGN.md
 */
export const status = {
  eligible: { DEFAULT: "#166940", solid: "#2FA269", soft: "#EAF8F1", line: "#B7E1CC" },
  check: { DEFAULT: "#7A5803", solid: "#D89E0B", soft: "#FEF7E4", line: "#F5DEA3" },
  ineligible: { DEFAULT: "#A52B1D", solid: "#CE3C2C", soft: "#FCE8E6", line: "#EDB1AB" },
} as const;

/**
 * 마감 임박도 색 (D-day 배지). 판정 3색(초록·노랑·빨강)과 겹치지 않게 보라 진하기로만 나타낸다.
 * 글씨는 모두 로고 보라(700), 테두리는 모두 보라 200. 마감이 가까울수록 바탕이 진하다 (soft = 바탕색, line = 테두리색, DEFAULT = 글씨색)
 * - urgent: 3일 이내
 * - soon: 7일 이내
 * - normal: 30일 이내 / later: 한 달 이상, 흰 바탕
 * - rolling: 상시, 채우지 않고 흰 바탕 + 보라 200 테두리 + 600 글씨 (마감 단계가 아니라서)
 * 마감은 purple-50 바탕 + purple-500 글씨
 */
export const deadline = {
  urgent: { DEFAULT: purple[700], solid: purple[400], soft: "#EAD6F5", line: purple[200] },
  soon: { DEFAULT: purple[700], solid: purple[300], soft: "#F2E5F9", line: purple[200] },
  normal: { DEFAULT: purple[700], solid: purple[200], soft: "#F9F3FC", line: purple[200] },
  later: { DEFAULT: purple[700], solid: purple[100], soft: "#FFFFFF", line: purple[200] },
  rolling: { DEFAULT: purple[600], solid: purple[200], soft: "#FFFFFF", line: purple[200] },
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
  line: purple[200], // 카드 테두리
  hairline: "#EBDDF5",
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
