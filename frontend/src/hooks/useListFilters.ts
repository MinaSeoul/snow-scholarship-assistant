import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { scholarshipApi, type ScholarshipListItem } from "@/api/client";
import { readPeriod, readSource, type PeriodFilter, type SourceFilter } from "@/components/admin/QueueFilters";
import { CATEGORIES, type Category } from "@/components/common/ListFilters";
import { STATUS_ORDER, type ScholarshipStatus } from "@/lib/constants";

export function useListFilters(studentId: string | null | undefined) {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const statusParam = searchParams.get("status");
  const status: "all" | ScholarshipStatus = STATUS_ORDER.includes(statusParam as ScholarshipStatus) ? (statusParam as ScholarshipStatus) : "all";
  const source = readSource(searchParams.get("source"));
  const categoryParam = searchParams.get("category");
  const category = CATEGORIES.includes(categoryParam as Category) ? (categoryParam as Category) : null;
  const period = readPeriod(searchParams.get("period"));

  const [search, setSearch] = useState<{ q: string; ids: Set<string> | null } | null>(null);
  useEffect(() => {
    setSearch(null);
    if (!q || !studentId) return;
    let alive = true;
    scholarshipApi.list(studentId, { q })
      .then((res) => alive && setSearch({ q, ids: new Set(res.items.map((item) => item.scholarship_id)) }))
      .catch(() => alive && setSearch({ q, ids: null }));
    return () => {
      alive = false;
    };
  }, [q, studentId]);

  const result = search?.q === q ? search : null;
  const found = result?.ids ?? null;

  const setParam = (key: string, value: string | null) =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete("page");
      return next;
    }, { replace: true });

  const matches = useCallback(
    (item: ScholarshipListItem) =>
      (!q || Boolean(found?.has(item.scholarship_id)))
      && (source === "all" || item.source === source)
      && (!category || item.category === category)
      && (period === "all" || item.closed === (period === "closed")),
    [q, found, source, category, period],
  );

  return {
    status,
    matches,
    searching: q !== "" && result === null,
    searchFailed: q !== "" && result !== null && found === null,
    setStatus: (value: "all" | ScholarshipStatus) => setParam("status", value === "all" ? null : value),
    clearSearch: () => setParam("q", null),
    reset: () => setSearchParams({}, { replace: true }),
    search: { value: q, onSearch: (value: string) => setParam("q", value.trim() || null) },
    filters: {
      source,
      period,
      onSource: (value: SourceFilter) => setParam("source", value === "all" ? null : value),
      onPeriod: (value: PeriodFilter) => setParam("period", value === "all" ? null : value),
    },
    categoryFor: (items: ScholarshipListItem[]) => ({
      options: CATEGORIES.filter((option) => items.some((item) => item.category === option)),
      value: category,
      onChange: (value: Category | null) => setParam("category", value),
    }),
  };
}

export function countByStatus(items: ScholarshipListItem[]): Record<ScholarshipStatus, number> {
  return Object.fromEntries(
    STATUS_ORDER.map((s) => [s, items.filter((item) => item.status === s).length]),
  ) as Record<ScholarshipStatus, number>;
}
