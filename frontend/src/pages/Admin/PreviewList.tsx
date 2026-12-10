import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { FILTER_GRID, FILTER_SEARCH, QueueFilters, readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { Loading } from "@/components/common/Loading";
import { Pagination } from "@/components/common/Pagination";
import { SearchBox } from "@/components/common/SearchBox";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
import {
  CATEGORIES,
  categoriesIn,
  CategoryFilter,
  type Category,
} from "@/components/common/ListFilters";
import { nextPreviewDeadline } from "@/lib/admin/preview";
import { errorMessage, fieldsFromScholarship } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";

const PAGE_SIZE = 10;

type ListParams = { source: SourceFilter; category: Category | null; period: PeriodFilter; q: string; page: number };

function readParams(params: URLSearchParams): ListParams {
  const category = params.get("category");
  const page = Number(params.get("page"));
  return {
    source: readSource(params.get("source")),
    category: CATEGORIES.includes(category as Category) ? (category as Category) : null,
    period: readPeriod(params.get("period")),
    q: params.get("q") ?? "",
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

function writeParams(list: ListParams): URLSearchParams {
  const params = new URLSearchParams();
  if (list.source !== "all") params.set("source", list.source);
  if (list.category) params.set("category", list.category);
  if (list.period !== "all") params.set("period", list.period);
  if (list.q.trim()) params.set("q", list.q.trim());
  if (list.page > 1) params.set("page", String(list.page));
  return params;
}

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

  const [searchParams, setSearchParams] = useSearchParams();
  const params = readParams(searchParams);
  const { source, category, period, q } = params;
  const [found, setFound] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!q.trim()) {
      setFound(null);
      return;
    }
    let alive = true;
    adminApi.list({ q: q.trim() })
      .then((res) => alive && setFound(new Set(res.items.map((item) => item.scholarship_id))))
      .catch((e) => alive && setError(errorMessage(e, "공고를 검색하지 못했어요.")));
    return () => {
      alive = false;
    };
  }, [q]);

  function update(change: Partial<ListParams>) {
    const pageOnly = Object.keys(change).every((key) => key === "page");
    setSearchParams(writeParams({ ...params, page: 1, ...change }), { replace: !pageOnly });
  }
  function goToPage(next: number) {
    update({ page: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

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
    && (period === "all" || Boolean(deadline?.closed) === (period === "closed"))
    && (found === null || found.has(s.id)),
  );
  const totalPages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const page = Math.min(params.page, totalPages);
  const pageItems = shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <PreviewLayout>
      <PageHeader eyebrow="SCHOLARSHIPS" title="장학 공고" description="장학팀이 승인한 공고만 마감이 가까운 순서로 보여 드려요." />

      {!items && !error && <Loading label="공고를 불러오고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

      {items && !error && (
        <>
          <div className={FILTER_GRID}>
            <div className="flex gap-1.5 overflow-x-auto sm:col-span-2 lg:col-span-1">
              <CategoryFilter options={categories} value={category} onChange={(value) => update({ category: value })} />
            </div>
            <SearchBox value={q} onSearch={(value) => update({ q: value })} placeholder="공고명·기관명·ID 검색" label="공고 검색" className={FILTER_SEARCH} />
            <p role="status" className="whitespace-nowrap text-sm font-semibold text-slate-600">
              장학 공고 {shown.length}건
              {totalPages > 1 && <span className="ml-1.5 font-medium text-slate-400">({page}/{totalPages}페이지)</span>}
            </p>
            <div className="flex flex-wrap items-center gap-2 sm:min-w-[23.375rem] sm:justify-end">
              <QueueFilters source={source} period={period} onSource={(value) => update({ source: value })} onPeriod={(value) => update({ period: value })} />
            </div>
          </div>
          {shown.length === 0 ? (
            all.length === 0
              ? <EmptyState title="학생에게 보이는 공고가 없어요" description="검수 대기열에서 공고를 승인하면 여기에 나타나요." />
              : <EmptyState title="해당하는 공고가 없어요" description="선택한 조건에 맞는 공고가 없어요." />
          ) : (
            <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
              {pageItems.map(({ s, fields, deadline }) => (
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
          <Pagination page={page} totalPages={totalPages} onChange={goToPage} className="mt-6" />
        </>
      )}
    </PreviewLayout>
  );
}
