import type { ScholarshipListItem } from "@/api/client";

export function deadlineTime(deadline: string): number {
  if (deadline.length === 10) return Date.parse(`${deadline}T23:59:59.999+09:00`);
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadline) ? deadline : `${deadline}+09:00`);
}

/** 교내·재단 마감 중 아직 안 지난 것 가운데 가장 빠른 마감 */
export function nextDeadline(item: ScholarshipListItem) {
  const school = item.dday_school;
  const foundation = item.dday_foundation;
  const openSchool = school && !school.closed ? school : null;
  const openFoundation = foundation && !foundation.closed ? foundation : null;
  if (!openSchool || !openFoundation) return openSchool ?? openFoundation;
  return deadlineTime(openSchool.deadline) <= deadlineTime(openFoundation.deadline) ? openSchool : openFoundation;
}

export type NextDeadline = ReturnType<typeof nextDeadline>;

/** 마감 임박순 정렬 키: 남은 마감 → 상시·마감일 없음 → 마감 지남 */
export function deadlineRank(item: ScholarshipListItem, deadline: NextDeadline): number {
  if (item.closed) return Number.MAX_VALUE;
  if (item.rolling || !deadline) return Number.MAX_SAFE_INTEGER;
  return deadlineTime(deadline.deadline);
}
