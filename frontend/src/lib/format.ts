export function displayValue(value: unknown, suffix = ""): string {
  if (value === null || value === undefined || value === "") return "미입력";
  return `${String(value)}${suffix}`;
}

export function formatBoolean(value: boolean | null | undefined, trueLabel = "예", falseLabel = "아니요") {
  if (value === null || value === undefined) return "미입력";
  return value ? trueLabel : falseLabel;
}

export function formatGpa(value: number | null | undefined) {
  return value === null || value === undefined ? "미입력" : `${value.toFixed(1)} / 4.5`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "미입력";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function formatNumber(value: number | null | undefined, suffix = "") {
  if (value === null || value === undefined) return "미입력";
  return `${new Intl.NumberFormat("ko-KR").format(value)}${suffix}`;
}

export function formatDeadline(value: string | null | undefined) {
  // 서버가 한국 시간(+09:00)으로 내려주는 값이라 시간대 변환 없이 잘라서 보여준다.
  if (!value) return null;
  return value.slice(0, 16).replace("T", " ");
}
