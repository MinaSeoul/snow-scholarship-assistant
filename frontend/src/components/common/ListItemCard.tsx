import type { ReactNode } from "react";
import type { ScholarshipListItem } from "@/api/client";
import { ScholarshipCard } from "./ScholarshipCard";
import { SOURCE_LABELS } from "@/lib/constants";
import type { NextDeadline } from "@/lib/deadline";
import { formatDeadline } from "@/lib/format";
import { useStudent } from "@/hooks/useStudent";

interface ListItemCardProps {
  item: ScholarshipListItem;
  deadline: NextDeadline;
  footer?: ReactNode;
  detailHref?: string;
  actionLabel?: string;
  /** 좁은 칸용 작은 배지·제목 (캘린더) */
  compact?: boolean;
}

export function ListItemCard({ item, deadline, footer, detailHref, actionLabel, compact }: ListItemCardProps) {
  const { studentId } = useStudent();
  return (
    <ScholarshipCard
      id={item.scholarship_id}
      name={item.name}
      sourceLabel={SOURCE_LABELS[item.source]}
      category={item.category}
      amount={item.amount}
      quota={item.quota}
      rolling={item.rolling && !item.closed}
      status={item.status}
      dday={deadline?.label ?? item.dday}
      deadline={formatDeadline(deadline?.deadline ?? item.deadline_school ?? item.deadline_foundation)}
      isClosed={item.closed}
      footer={footer}
      detailHref={detailHref}
      actionLabel={actionLabel}
      compact={compact}
    />
  );
}
