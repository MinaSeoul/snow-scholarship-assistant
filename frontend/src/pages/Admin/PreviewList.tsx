import { MonitorSmartphone } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { adminApi, scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
import {
  categoriesIn,
  CategoryFilter,
  DeadlineLegend,
  ExcludeClosedToggle,
  SourceSelect,
  type Category,
  type SourceFilter,
} from "@/components/common/ListFilters";
import { nextPreviewDeadline } from "@/lib/admin/preview";
import { errorMessage, fieldsFromScholarship } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";

export default function AdminPreviewListPage() {
  const [items, setItems] = useState<ScholarshipDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setItems(null);
    try {
      // 학생에게 보이는 공고만, 학생 API로 불러온다 (승인본 적용은 서버가 한다)
      const { items: all } = await adminApi.list();
      const visible = all.filter((item) => item.visible_to_students);
      setItems(await Promise.all(visible.map((item) => scholarshipApi.get(item.scholarship_id))));
    } catch (e) {
      setError(errorMessage(e, "공고를 불러오지 못했어요."));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [category, setCategory] = useState<Category | null>(null);
  const [source, setSource] = useState<SourceFilter>("all");
  const [excludeClosed, setExcludeClosed] = useState(false);

  const all = useMemo(() => {
    const visible = (items ?? []).map((s) => {
      const fields = fieldsFromScholarship(s);
      return { s, fields, deadline: nextPreviewDeadline(fields) };
    });
    // 마감 전 → 마감일 없음·상시 → 마감 지남, 같은 칸에서는 마감 빠른 순
    const rank = (r: (typeof visible)[number]) => (r.deadline?.closed ? 2 : !r.deadline || r.s.rolling ? 1 : 0);
    visible.sort((a, b) => rank(a) - rank(b) || (a.deadline?.deadline ?? "").localeCompare(b.deadline?.deadline ?? ""));
    return visible;
  }, [items]);
  const categories = categoriesIn((items ?? []).map((s) => ({ category: s.category })));
  const shown = all.filter(({ s, deadline }) =>
    (source === "all" || s.source === source)
    && (category === null || s.category === category)
    && (!excludeClosed || !deadline?.closed),
  );

  return (
    <PreviewLayout>
      <PageHeader eyebrow="SCHOLARSHIPS" title="장학 공고" description="장학팀이 승인한 공고만 마감이 가까운 순서로 보여 드려요." />

      {!items && !error && <Loading label="공고를 불러오고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

      {items && (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 lg:flex-nowrap lg:items-end">
            <div className="min-w-0 space-y-2">
              <p role="status" className="whitespace-nowrap text-base font-bold text-slate-700">
                장학 공고 <span className="text-lg font-extrabold text-ink">{shown.length}</span>건
                {shown.length !== all.length && <span className="text-sm font-medium text-slate-400"> / 전체 {all.length}건</span>}
              </p>
              <DeadlineLegend />
            </div>
            <div className="-mx-4 flex items-center gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:pb-0">
              <CategoryFilter options={categories} value={category} onChange={setCategory} />
              <SourceSelect value={source} onChange={setSource} />
              <ExcludeClosedToggle checked={excludeClosed} onChange={setExcludeClosed} />
            </div>
          </div>
          <p className="text-wrap-ko mb-4 flex items-start gap-1.5 text-xs leading-5 text-slate-500">
            <MonitorSmartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            학생에게 보이는 화면이에요.
          </p>
          {shown.length === 0 ? (
            all.length === 0
              ? <EmptyState title="학생에게 보이는 공고가 없어요" description="검수 대기열에서 공고를 승인하면 여기에 나타나요." />
              : <EmptyState title="해당하는 공고가 없어요" description="선택한 조건에 맞는 공고가 없어요." />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {shown.map(({ s, fields, deadline }) => (
                <ScholarshipCard
                  key={s.id}
                  id={s.id}
                  name={fields.name}
                  sourceLabel={SOURCE_LABELS[s.source]}
                  category={s.category}
                  amount={fields.amount || null}
                  quota={fields.quota || null}
                  rolling={s.rolling && !deadline?.closed}
                  dday={deadline?.label}
                  deadline={deadline?.deadline}
                  isClosed={deadline?.closed}
                  conditions={[`자격 조건 ${(s.conditions ?? []).filter((c) => c.type !== "preferred").length}개`]}
                  showScrap={false}
                  detailHref={`/admin/preview/${encodeURIComponent(s.id)}`}
                />
              ))}
            </div>
          )}
        </>
      )}
    </PreviewLayout>
  );
}
