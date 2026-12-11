import { useMemo } from "react";
import { PageHeader } from "@/components/admin/PageParts";
import { PreviewCard } from "@/components/admin/PreviewCard";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { EmptyState } from "@/components/common/EmptyState";
import { FilterPanel, ResultBar } from "@/components/common/FilterPanel";
import { Loading } from "@/components/common/Loading";
import { Pagination } from "@/components/common/Pagination";
import { ViewToggle } from "@/components/common/ViewToggle";
import { usePreviewFilters, usePreviewScholarships } from "@/hooks/usePreview";
import { nextPreviewDeadline } from "@/lib/admin/preview";
import { fieldsFromScholarship } from "@/lib/admin/store";

const PAGE_SIZE = 10;

export default function AdminPreviewListPage() {
  const { items, error, load } = usePreviewScholarships();
  const { q, page: wanted, update, matches, notice, panelProps } = usePreviewFilters();

  function goToPage(next: number) {
    update({ page: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const all = useMemo(() => {
    const visible = (items ?? []).map((s) => ({ s, deadline: nextPreviewDeadline(fieldsFromScholarship(s)) }));
    // 마감 전 → 마감일 없음·상시 → 마감 지남, 같은 칸에서는 마감 빠른 순
    const rank = (r: (typeof visible)[number]) => (r.deadline?.closed ? 2 : !r.deadline || r.s.rolling ? 1 : 0);
    visible.sort((a, b) => rank(a) - rank(b) || (a.deadline?.deadline ?? "").localeCompare(b.deadline?.deadline ?? ""));
    return visible.map(({ s }) => s);
  }, [items]);
  const shown = all.filter(matches);
  const totalPages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(wanted, totalPages);
  const pageItems = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <PreviewLayout>
      <PageHeader
        eyebrow="SCHOLARSHIPS"
        title="장학 공고"
        description="장학팀이 공개한 공고만 마감이 가까운 순서로 보여 드려요."
        action={<ViewToggle current="list" group="admin" />}
      />

      {!items && !error && <Loading label="공고를 불러오고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

      {items && !error && (
        <>
          <FilterPanel {...panelProps(items)} />
          <ResultBar total={shown.length} query={q} />
          {shown.length === 0 ? (
            all.length === 0
              ? <EmptyState title="학생에게 보이는 공고가 없어요" description="검수 대기열에서 공고를 공개하면 여기에 나타나요." />
              : notice
                ? <p role="status" className="surface p-4 text-sm text-slate-500">{notice}</p>
                : <EmptyState title="해당하는 공고가 없어요" description="선택한 조건에 맞는 공고가 없어요." />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {pageItems.map((s) => <PreviewCard key={s.id} scholarship={s} />)}
            </div>
          )}
          <Pagination page={page} totalPages={totalPages} onChange={goToPage} className="mt-6" />
        </>
      )}
    </PreviewLayout>
  );
}
