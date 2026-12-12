/**
 * 지원 준비 화면: 필수 서류를 다 체크한 순간 띄우는 완료 팝업의 문구와 버튼을 정한다.
 * 저장하는 상태는 없다. 화면이 이미 가진 공고 정보만으로 조합하고, 데이터에 없는 내용(방문 장소 등)은 지어내지 않는다.
 *
 * 순서: 단계(교내/재단) → 마감 상태 → 남은 지원서 문항 → 접수 방법
 * - 교내·재단 마감이 둘 다 있으면 교내 추천 단계부터: 날짜는 교내 마감, 접수처는 「학교」, 링크는 2단계 주소일 수 있어 원문으로 대신한다
 * - 마감이 지났으면 제출 안내 대신 원문 확인만
 * - 아직 안 쓴 문항이 있으면 지원서 쓰기로 보낸다 (작성 내용은 이 브라우저에만 있어 단정하지 않는 말투)
 * - 접수 방법이 없으면 원문 확인, 링크·주소가 없으면 그 버튼을 빼고 원문으로 대신한다
 */
import { formatKoreanDate } from "@/lib/format";

export type SubmitMethod = "online" | "email" | "visit" | "foundation_site";

export interface DeadlineState {
  deadline: string;
  days_left: number;
  closed: boolean;
}

export interface CompletionInput {
  school: DeadlineState | null;
  foundation: DeadlineState | null;
  rolling: boolean;
  method: SubmitMethod | null;
  submitUrl: string | null;
  email: string | null;
  sourceUrl: string | null;
  /** 공고 본문 지원서 문항 수 */
  essayCount: number;
  /** 그중 아직 한 글자도 안 쓴 문항 번호 (0부터) */
  emptyEssays: number[];
  /** 본문 문항 없이 첨부 양식으로 쓰는 지원서 이름 */
  writingForms: string[];
  /** 체크 안 한 선택 서류가 남았는지 */
  optionalLeft: boolean;
}

export type CompletionAction =
  | { kind: "write"; label: string; essay: number | null }
  | { kind: "link"; label: string; href: string }
  | { kind: "copy"; label: string; value: string };

export interface CompletionGuide {
  title: string;
  lines: string[];
  action: CompletionAction | null;
}

/** "12월 20일 (일)" + 23:59 마감이 아니면 " 17시" / " 11시 30분" */
export function deadlineText(iso: string): string {
  const date = formatKoreanDate(iso);
  const time = iso.slice(11, 16);
  if (!time || time === "23:59" || time === "00:00") return date;
  const [h, m] = time.split(":").map(Number);
  return `${date} ${h}시${m ? ` ${m}분` : ""}`;
}

export function completionGuide(input: CompletionInput): CompletionGuide {
  const twoStage = input.school != null && input.foundation != null;
  const deadline = input.school ?? input.foundation;
  const title = input.optionalLeft ? "필수 서류 준비가 끝났어요! 🎉" : "서류 준비가 끝났어요! 🎉";
  const source: CompletionAction | null = input.sourceUrl ? { kind: "link", label: "공고 원문 보기", href: input.sourceUrl } : null;

  // 마감이 지났으면 제출 안내를 하지 않는다 (교내 단계가 있는 공고는 교내 마감 기준)
  if (deadline?.closed) {
    const which = twoStage ? "교내 접수 마감이" : "마감이";
    return { title, lines: [`${which} 지났어요. 추가 모집이 있는지 공고 원문에서 확인해 주세요.`], action: source };
  }

  const lines: string[] = [];
  if (twoStage) lines.push("교내 추천을 먼저 받아야 하는 공고라, 학교에 먼저 제출해요.");
  if (input.rolling) lines.push("상시 모집 공고예요.");

  const when = !deadline ? "" : deadline.days_left === 0 ? `오늘(${deadlineText(deadline.deadline)}) 마감이에요. ` : "";
  const until = deadline && deadline.days_left > 0 ? `${deadlineText(deadline.deadline)}까지 ` : deadline ? "마감 전까지 " : "";
  const hasWriting = input.essayCount > 0 || input.writingForms.length > 0;
  const what = hasWriting ? "서류와 지원서를" : "서류를";

  // 아직 안 쓴 문항이 있으면 지원서 쓰기가 다음 할 일
  if (input.emptyEssays.length > 0) {
    lines.push(`${when}아직 안 쓴 지원서 문항이 ${input.emptyEssays.length}개 있어요. ${until}서류와 함께 제출해야 해요.`);
    return { title, lines: placeRolling(lines), action: { kind: "write", label: "지원서 쓰러 가기", essay: input.emptyEssays[0] } };
  }
  if (input.essayCount === 0 && input.writingForms.length > 0) {
    lines.push(`첨부 양식(${input.writingForms.join(", ")})도 작성해서 함께 내야 해요.`);
  }

  const to = twoStage ? "학교에 " : "";
  let action: CompletionAction | null = source;
  switch (input.method) {
    case "online":
      lines.push(`${when}${until}${to}온라인으로 ${what} 제출해 주세요.`);
      if (input.submitUrl && !twoStage) action = { kind: "link", label: "제출하러 가기", href: input.submitUrl };
      break;
    case "foundation_site":
      lines.push(`${when}${until}${twoStage ? to : "재단 홈페이지에서 "}${what} 제출해 주세요.`);
      if (input.submitUrl && !twoStage) action = { kind: "link", label: "제출하러 가기", href: input.submitUrl };
      break;
    case "email":
      lines.push(`${when}${until}${to}이메일${input.email ? `(${input.email})` : ""}로 ${what} 보내 주세요.`);
      if (input.email) action = { kind: "copy", label: "이메일 주소 복사", value: input.email };
      break;
    case "visit":
      lines.push(`${when}${until}${to}직접 방문해서 ${what} 접수해 주세요.`);
      break;
    default:
      lines.push(`${when}${until ? `${until}제출해야 해요. ` : ""}제출 방법은 공고 원문에서 확인해 주세요.`);
  }
  return { title, lines: placeRolling(lines), action };
}

/** 「상시 모집」 안내는 마지막 줄 뒤로 (날짜 안내를 먼저 읽게) */
function placeRolling(lines: string[]): string[] {
  const i = lines.findIndex((line) => line.startsWith("상시 모집"));
  if (i < 0) return lines.map(tidy);
  const rest = lines.filter((_, j) => j !== i);
  return [...rest, lines[i]].map(tidy);
}

function tidy(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}
