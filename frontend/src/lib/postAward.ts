import type { ScholarshipDetail } from "@/api/client";
import { POST_AWARD_NOTES } from "@/lib/postAwardNotes";

export type PostAwardKind = "activity" | "duplicate" | "grade" | "leave" | "report";

export interface PostAwardItem {
  key: string;
  kind: PostAwardKind;
  title: string;
  detail?: string | null;
  evidence?: string | null;
  file?: string | null;
  page?: number | null;
}

export function postAwardItems(s: ScholarshipDetail): PostAwardItem[] {
  const notes = POST_AWARD_NOTES[s.id];
  if (notes) return notes.map((note, i) => ({ key: `note-${i}`, ...note }));

  const dp = s.duplicate_policy;
  if (!dp || dp.allowed === true || (dp.allowed !== false && !dp.note)) return [];
  return [{
    key: "duplicate",
    kind: "duplicate",
    title: dp.allowed === false ? "다른 장학금은 함께 받을 수 없어요" : "다른 장학금을 받을 때 규정이 있어요",
    detail: dp.note,
    evidence: dp.evidence,
    file: dp.file,
    page: dp.page,
  }];
}
