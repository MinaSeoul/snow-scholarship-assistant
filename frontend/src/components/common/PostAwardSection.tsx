import { CalendarCheck, CircleAlert, Copy, FileText, GraduationCap, type LucideIcon } from "lucide-react";
import { attachmentUrl, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailItem, DetailSection, ITEM_TEXT, SourceLink, SourceQuote } from "./DetailParts";
import { postAwardItems, type PostAwardKind } from "@/lib/postAward";

const KIND_ICONS: Record<PostAwardKind, LucideIcon> = {
  activity: CalendarCheck,
  duplicate: Copy,
  grade: GraduationCap,
  report: FileText,
  other: CircleAlert,
};

export function PostAwardSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const items = postAwardItems(scholarship);
  if (items.length === 0) return null;

  return (
    <DetailSection title="받은 뒤 지킬 것" note="선발 후 재단과 지켜야 하는 약속이에요">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {items.map((item) => {
            const Icon = KIND_ICONS[item.kind];
            return (
              <DetailItem key={item.key} icon={<Icon className="h-5 w-5" />} title={item.title}>
                {item.detail && <p className={ITEM_TEXT}>{item.detail}</p>}
                {item.penalty && <p className="text-sm font-bold leading-6 text-ineligible">어기면 반환·자격 정지 등 불이익이 있어요</p>}
                <SourceQuote
                  source={item.evidence && <SourceLink file={item.file} page={item.page} href={attachmentUrl(scholarship, item.file, item.page)} />}
                  quote={item.evidence}
                />
              </DetailItem>
            );
          })}
        </ul>
      </DetailCard>
    </DetailSection>
  );
}
