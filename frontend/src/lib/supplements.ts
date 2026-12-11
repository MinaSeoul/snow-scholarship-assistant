import type { Supplements } from "@/api/client";

/** 화면 라벨용: "전체 평점 3.8 / 4.3". 값이 없으면 빈 배열 */
export function describeSupplements(supplements?: Supplements | null): string[] {
  if (!supplements) return [];
  const out: string[] = [];
  if (supplements.gpa_total_43 != null) out.push(`전체 평점 ${supplements.gpa_total_43} / 4.3`);
  if (supplements.gpa_total != null) out.push(`전체 평점 ${supplements.gpa_total} / 4.5`);
  return out;
}
