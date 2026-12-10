/** "2026-11-23" 또는 ISO 시각 → "2026.11.23" / "2026.11.30 16:01" (한국 시간) */
export function formatStamp(value: string | null | undefined): string {
  if (!value) return "기록 없음";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.replace(/-/g, ".");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}.${get("month")}.${get("day")} ${get("hour")}:${get("minute")}`;
}

export function changeLabel(label: string): string {
  return label.replace(/^C\d+ /, "");
}

export function formatFieldValue(value: string): string {
  if (!value.trim()) return "(비어 있음)";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value.replace("T", " ");
  return value;
}
