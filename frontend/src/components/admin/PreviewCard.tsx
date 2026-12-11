import type { ReactNode } from "react";
import type { ScholarshipDetail } from "@/api/client";
import { ScholarshipCard } from "@/components/common/ScholarshipCard";
import { nextPreviewDeadline } from "@/lib/admin/preview";
import { fieldsFromScholarship } from "@/lib/admin/store";
import { SOURCE_LABELS } from "@/lib/constants";

export function PreviewCard({ scholarship: s, compact, footer }: { scholarship: ScholarshipDetail; compact?: boolean; footer?: ReactNode }) {
  const fields = fieldsFromScholarship(s);
  const deadline = nextPreviewDeadline(fields);
  return (
    <ScholarshipCard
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
      showScrap={false}
      detailHref={`/admin/preview/${encodeURIComponent(s.id)}`}
      compact={compact}
      footer={footer}
    />
  );
}
