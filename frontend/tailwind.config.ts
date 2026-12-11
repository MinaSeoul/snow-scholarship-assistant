import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import { blue, brand, cssVariables, deadline, purple, shadowCard, slate, status, surface, text } from "./src/lib/palette";

// 색 값은 src/lib/palette.ts 한 곳에서만 고친다. 기준 문서: DESIGN.md
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Tailwind 기본 blue·slate를 보라·따뜻한 회색 단계로 바꿈 (기존 blue-* 클래스도 보라가 됨)
        blue,
        purple,
        slate,
        brand,
        eligible: status.eligible,
        check: status.check,
        ineligible: status.ineligible,
        urgent: deadline.urgent,
        soon: deadline.soon,
        normal: deadline.normal,
        later: deadline.later,
        rolling: deadline.rolling,
        page: surface.page,
        sunken: surface.sunken,
        line: surface.line,
        ink: text,
        // shadcn 계열 이름 (button 등 공통 컴포넌트가 씀)
        border: surface.line,
        background: surface.page,
        foreground: text.DEFAULT,
        primary: { DEFAULT: brand.DEFAULT, foreground: "#FFFFFF" },
        muted: { DEFAULT: slate[100], foreground: text.muted },
        card: { DEFAULT: surface.card, foreground: text.DEFAULT },
      },
      borderColor: { purple: { ...purple, 100: surface.hairline }, slate: { ...slate, 100: surface.hairline, 200: surface.line, 300: surface.line } },
      fontFamily: {
        // 본문: Pretendard / 제목·큰 숫자: 숙명눈꽃체 (globals.css @font-face)
        sans: ['"Pretendard Variable"', "Pretendard", '"Apple SD Gothic Neo"', '"Noto Sans KR"', "system-ui", "sans-serif"],
        display: ['"SMU Snowflake"', '"Pretendard Variable"', "Pretendard", "sans-serif"],
      },
      borderRadius: { xl: "0.8rem" },
      boxShadow: { card: shadowCard },
    },
  },
  plugins: [plugin(({ addBase }) => addBase({ ":root": cssVariables }))],
} satisfies Config;
