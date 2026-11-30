import type { ReactNode } from "react";
import type { ScholarshipListItem } from "@/api/client";
import { ScholarshipCard } from "./ScholarshipCard";
import { SOURCE_LABELS } from "@/lib/constants";
import type { NextDeadline } from "@/lib/deadline";
import { formatDeadline } from "@/lib/format";
import type { CheckProgress } from "@/lib/selfCheck";

interface ListItemCardProps {
  item: ScholarshipListItem;
  deadline: NextDeadline;
  /** 상세 화면에서 체크한 본인 확인 진행도 (확인 필요 공고만) */
  progress?: CheckProgress;
  footer?: ReactNode;
  detailHref?: string;
  actionLabel?: string;
}

export function ListItemCard({ item, deadline, progress, footer, detailHref, actionLabel }: ListItemCardProps) {
  const needsCheck = item.status === "needs_check";
  const { met, total, waived } = item.summary;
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
      conditions={[`조건 ${met}/${total - waived} 충족`]}
      checkCount={needsCheck ? (progress ? progress.total - progress.done : item.summary.to_check) : null}
      autoCleared={needsCheck && item.summary.auto_cleared}
      selfConfirmed={progress?.complete ?? false}
      footer={footer}
      detailHref={detailHref}
      actionLabel={actionLabel}
    />
  );
}
