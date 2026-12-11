/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  /** 시연 기준일 YYYY-MM-DD (서버 DEMO_TODAY와 같은 값). 비우면 실제 날짜 */
  readonly VITE_DEMO_TODAY?: string;
}
