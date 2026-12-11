import type { PostAward, ScholarshipDetail } from "@/api/client";

export type PostAwardKind = PostAward["kind"];

export const POST_AWARD_LABELS: Record<PostAwardKind, string> = {
  duplicate: "중복 수혜",
  grade: "성적 유지",
  leave: "휴학·학적",
  report: "제출",
  activity: "행사·활동",
};

export function postAwardItems(s: ScholarshipDetail): PostAward[] {
  if (s.post_award) return s.post_award;

  const dp = s.duplicate_policy;
  if (!dp || dp.allowed === true || (dp.allowed !== false && !dp.note)) return [];
  return [{
    kind: "duplicate",
    title: dp.allowed === false ? "다른 장학금은 함께 받을 수 없어요" : "다른 장학금을 받을 때 규정이 있어요",
    detail: dp.note?.slice(0, 300),
    evidence: dp.evidence?.slice(0, 500),
    file: dp.file,
    page: dp.page,
  }];
}

export function postAwardText(items: PostAward[]): string {
  return items
    .filter((item) => item.title.trim())
    .map((item) => [`[${POST_AWARD_LABELS[item.kind]}] ${item.title.trim()}`, item.detail?.trim(), item.evidence?.trim()].filter(Boolean).join(" / "))
    .join("\n");
}
