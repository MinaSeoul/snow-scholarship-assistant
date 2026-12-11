import { useCallback } from "react";
import type { ScholarshipListItem } from "@/api/client";
import { FilterPanel, StatusTabs } from "./FilterPanel";
import { LastYearCalendar } from "./LastYearCalendar";
import { ListItemCard } from "./ListItemCard";
import { countByStatus, useListFilters } from "@/hooks/useListFilters";
import { nextDeadline } from "@/lib/deadline";

/**
 * 작년 이맘때 열린 공고 (달력). 예년 같은 시기(2주 전~30일 뒤)에 열렸던 회차를
 * 올해 달력의 같은 시기 칸에 올려서, 곧 다시 열릴 수 있는 공고를 미리 준비하게 한다.
 * 과거 기준이라 올해 일정을 단정하지 않는다.
 */
export function LastYearSection({ items, studentId, view }: { items: ScholarshipListItem[]; studentId: string; view: "list" | "calendar" }) {
  const { status, matches, searching, searchFailed, setStatus, search, filters, categoryFor } = useListFilters(studentId);
  const isShown = useCallback((item: ScholarshipListItem) => matches(item) && (status === "all" || item.status === status), [matches, status]);

  return (
    <LastYearCalendar
      view={view}
      items={items}
      isShown={isShown}
      notice={searching ? "공고를 찾고 있어요." : searchFailed ? "공고를 검색하지 못했어요. 다시 검색해 주세요." : null}
      panel={(all) => {
        const base = all.filter(matches);
        return (
          <FilterPanel
            tabs={<StatusTabs counts={countByStatus(base)} total={base.length} value={status} onChange={setStatus} />}
            search={search}
            filters={filters}
            category={categoryFor(all)}
          />
        );
      }}
      renderCard={(item, footer, compact) => <ListItemCard item={item} deadline={nextDeadline(item)} compact={compact} footer={footer} />}
    />
  );
}
