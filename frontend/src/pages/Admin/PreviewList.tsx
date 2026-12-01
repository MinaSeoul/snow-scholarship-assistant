import { useCallback, useEffect, useMemo, useState } from "react";
import { adminApi, scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { PageHeader } from "@/components/admin/PageParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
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

  const shown = useMemo(() => {
    const visible = (items ?? []).map((s) => {
      const fields = fieldsFromScholarship(s);
      return { s, fields, deadline: nextPreviewDeadline(fields) };
    });
    // 마감 전 → 마감일 없음·상시 → 마감 지남, 같은 칸에서는 마감 빠른 순
    const rank = (r: (typeof visible)[number]) => (r.deadline?.closed ? 2 : !r.deadline || r.s.rolling ? 1 : 0);
    visible.sort((a, b) => rank(a) - rank(b) || (a.deadline?.deadline ?? "").localeCompare(b.deadline?.deadline ?? ""));
    return visible;
  }, [items]);

  return (
    <PreviewLayout>
      <PageHeader eyebrow="SCHOLARSHIPS" title="장학 공고" description="장학팀이 승인한 공고만 마감이 가까운 순서로 보여 드려요." />

      {!items && !error && <Loading label="공고를 불러오고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}

      {items && (
        <>
          <p role="status" className="mb-3 text-sm font-semibold text-slate-600">
            장학 공고 {shown.length}건
          </p>
          {shown.length === 0 ? (
            <EmptyState title="학생에게 보이는 공고가 없어요" description="검수 대기열에서 공고를 승인하면 여기에 나타나요." />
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
