import { kstToday } from "@/lib/today";
export function displayValue(value: unknown, suffix = ""): string {
  if (value === null || value === undefined || value === "") return "미입력";
  return `${String(value)}${suffix}`;
}

export function formatBoolean(value: boolean | null | undefined, trueLabel = "예", falseLabel = "아니요") {
  if (value === null || value === undefined) return "미입력";
  return value ? trueLabel : falseLabel;
}

export function formatGpa(value: number | null | undefined, scale: 4.5 | 4.3 = 4.5) {
  if (value === null || value === undefined) return "미입력";
  // 4.3 만점은 포털이 소수 둘째 자리까지 줘요 (예: 3.54)
  return `${scale === 4.3 ? Number(value.toFixed(2)) : value.toFixed(1)} / ${scale}`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "미입력";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** 생년월일 'YYYY-MM-DD' → '2006년 5월 22일' (시간대 변환 없이 글자 그대로 읽는다) */
export function formatBirthDate(value: string | null | undefined): string {
  if (!value) return "미입력";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일` : value;
}

export function formatNumber(value: number | null | undefined, suffix = "") {
  if (value === null || value === undefined) return "미입력";
  return `${new Intl.NumberFormat("ko-KR").format(value)}${suffix}`;
}

export function formatDeadline(value: string | null | undefined) {
  // 서버가 한국 시간(+09:00)으로 내려주는 값이라 시간대 변환 없이 잘라서 보여준다.
  if (!value) return null;
  if (value.slice(16, 19) === ":59") return value.slice(0, 10);
  return value.slice(0, 16).replace("T", " ");
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-08" → "12/08(화)". 서버가 날짜만 내려주므로 시간대 변환 없이 직접 계산한다. */
export function formatMonthDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}(${WEEKDAYS[new Date(y, m - 1, d).getDay()]})`;
}

/** 외부 링크는 http(s)만 연다. */
export function safeUrl(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/** 공고 원문 주소: 여러 개면 「 | 」나 「, 」로 이어져 있어 첫 주소만 쓴다 (주소 안의 쉼표는 뒤에 공백이 없어 그대로 둔다) */
export function firstSourceUrl(value: string | null | undefined): string | null {
  return safeUrl(value?.split(/\s*\|\s*|,\s+/)[0].trim());
}

// 원문 파일 종류 → 학생이 볼 이름. 백엔드 app/snowchat/messages.py source_label과 같은 규칙
const FILE_KINDS: Record<string, string> = {
  notice: "공고문",
  guide: "안내문",
  essay_form: "자기소개서 양식",
  application_form: "신청서 양식",
  recommendation_form: "추천서 양식",
};

/** "EX-2026-014_guide.pdf" → "안내문", "..._notice_2.pdf" → "공고문 2", 없으면 "공고문" */
export function sourceLabel(file: string | null | undefined): string {
  if (!file) return "공고문";
  const stem = file.split("/").pop()!.replace(/\.[^.]+$/, "");
  let kind = stem.includes("_") ? stem.slice(stem.indexOf("_") + 1) : stem;
  const match = kind.match(/^(.*)_(\d+)$/);
  const num = match ? match[2] : null;
  if (match) kind = match[1];
  const label = FILE_KINDS[kind] ?? "첨부 문서";
  return num ? `${label} ${num}` : label;
}

/** 공고 데이터에 서류 대신 들어간 "없음(별도 신청절차 없음)" 같은 줄 */
export function isPlaceholderDocument(name: string): boolean {
  return /^없음/.test(name.trim());
}

export function documentLabel(name: string): string {
  return name.replace(/\s*\([^()]*세부 목록은 원문[^()]*\)/g, "").trim();
}

export function formatKoreanDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  const year = y === Number(kstToday().slice(0, 4)) ? "" : `${y}년 `;
  return `${year}${m}월 ${d}일 (${WEEKDAYS[new Date(y, m - 1, d).getDay()]})`;
}

export function cardText(value?: string | null): string {
  const text = (value ?? "").replace(/\s*\([^()]*원문 미기재[^()]*\)/g, "").trim();
  return text === "원문 미기재" ? "" : text;
}
