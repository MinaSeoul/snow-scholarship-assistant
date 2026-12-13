import { useMemo } from "react";
import { PageHeader } from "@/components/admin/PageParts";
import { PreviewCard } from "@/components/admin/PreviewCard";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { EmptyState } from "@/components/common/EmptyState";
import { EventCalendar } from "@/components/common/EventCalendar";
import { FilterPanel } from "@/components/common/FilterPanel";
import { Loading } from "@/components/common/Loading";
import { ViewToggle } from "@/components/common/ViewToggle";
import { usePreviewFilters, usePreviewScholarships } from "@/hooks/usePreview";
import { buildEvents, toCalendarItem } from "@/lib/calendar";

export default function AdminPreviewCalendarPage() {
  const { items, error, load } = usePreviewScholarships();
  const { matches, notice, panelProps } = usePreviewFilters();

  const details = useMemo(() => new Map((items ?? []).map((s) => [s.id, s])), [items]);
  const events = useMemo(() => buildEvents((items ?? []).filter(matches).map(toCalendarItem), details), [items, matches, details]);

  return (
    <PreviewLayout>
      <PageHeader
        eyebrow="SCHOLARSHIPS"
        title="장학 캘린더"
        description="모집 시작·마감·발표 날짜를 보여 드려요."
        action={<ViewToggle current="calendar" group="admin" />}
      />

      {!items && !error && <Loading label="캘린더를 준비하고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

      {items && !error && (
        <>
          <FilterPanel {...panelProps(items)} />
          {notice && <p role="status" className="mb-3 text-sm text-slate-500">{notice}</p>}
          <EventCalendar events={events} renderCard={({ scholarship }) => <PreviewCard scholarship={scholarship} compact />} />
        </>
      )}
    </PreviewLayout>
  );
}
