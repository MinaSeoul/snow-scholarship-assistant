import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { CATEGORIES, categoriesIn, type Category } from "@/components/common/ListFilters";
import { nextPreviewDeadline } from "@/lib/admin/preview";
import { errorMessage, fieldsFromScholarship } from "@/lib/admin/store";

export function usePreviewScholarships() {
  const [items, setItems] = useState<ScholarshipDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setItems(null);
    try {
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

  return { items, error, load };
}

type ListParams = { source: SourceFilter; category: Category | null; period: PeriodFilter; q: string; page: number };

function readParams(params: URLSearchParams): ListParams {
  const category = params.get("category");
  const page = Number(params.get("page"));
  return {
    source: readSource(params.get("source")),
    category: CATEGORIES.includes(category as Category) ? (category as Category) : null,
    period: readPeriod(params.get("period")),
    q: (params.get("q") ?? "").trim(),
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

export function usePreviewFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const params = readParams(searchParams);
  const { source, category, period, q, page } = params;
  const [search, setSearch] = useState<{ q: string; ids: Set<string> | null } | null>(null);

  useEffect(() => {
    if (!q) return;
    let alive = true;
    adminApi.list({ q })
      .then((res) => alive && setSearch({ q, ids: new Set(res.items.map((item) => item.scholarship_id)) }))
      .catch(() => alive && setSearch({ q, ids: null }));
    return () => {
      alive = false;
    };
  }, [q]);

  const result = search?.q === q ? search : null;
  const found = result?.ids ?? null;

  function update(change: Partial<ListParams>) {
    const pageOnly = Object.keys(change).every((key) => key === "page");
    setSearchParams(writeParams({ ...params, page: 1, ...change }), { replace: !pageOnly });
  }

  const matches = useCallback(
    (s: ScholarshipDetail) =>
      (!q || Boolean(found?.has(s.id)))
      && (source === "all" || s.source === source)
      && (category === null || s.category === category)
      && (period === "all" || Boolean(nextPreviewDeadline(fieldsFromScholarship(s))?.closed) === (period === "closed")),
    [q, found, source, category, period],
  );

  return {
    q,
    page,
    update,
    matches,
    notice: q && !result ? "공고를 찾고 있어요." : q && !found ? "공고를 검색하지 못했어요. 다시 검색해 주세요." : null,
    panelProps: (items: ScholarshipDetail[]) => ({
      search: { value: q, onSearch: (value: string) => update({ q: value }) },
      filters: { source, period, onSource: (value: SourceFilter) => update({ source: value }), onPeriod: (value: PeriodFilter) => update({ period: value }) },
      category: { options: categoriesIn(items.map((s) => ({ category: s.category }))), value: category, onChange: (value: Category | null) => update({ category: value }) },
    }),
  };
}
