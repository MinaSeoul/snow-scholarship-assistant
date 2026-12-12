/**
 * 오늘 날짜 (한국 시간). 시연 모드에서는 VITE_DEMO_TODAY(YYYY-MM-DD)를 오늘로 본다.
 *
 * 서버의 DEMO_TODAY와 같은 값을 넣어야 화면(캘린더·이맘때 공고·변경됨 배지)과 서버(D-day·마감 구분·알림)가 맞는다.
 * 서버 값은 GET /health/data의 demo_today로 확인할 수 있다. 빌드할 때 들어가므로 바꾸면 다시 배포해야 한다.
 */
const DEMO_TODAY = (() => {
  const value = (import.meta.env.VITE_DEMO_TODAY ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
})();

function realKstToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/** 오늘 "YYYY-MM-DD" (한국 시간, 시연 모드면 시연 기준일) */
export function kstToday(): string {
  return DEMO_TODAY ?? realKstToday();
}

/** 지금 시각(ms). 시연 모드면 날짜만 시연 기준일로 바꾸고 시각은 지금 시각 */
export function nowMs(): number {
  const now = Date.now();
  if (!DEMO_TODAY) return now;
  const shift = Date.parse(`${DEMO_TODAY}T00:00:00+09:00`) - Date.parse(`${realKstToday()}T00:00:00+09:00`);
  return now + shift;
}

export const isDemoMode = DEMO_TODAY !== null;
