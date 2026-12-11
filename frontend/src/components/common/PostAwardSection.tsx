import { CalendarCheck, CalendarX2, Copy, FileText, GraduationCap, type LucideIcon } from "lucide-react";
import { attachmentUrl, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailItem, DetailSection, ITEM_TEXT, SourceLink, SourceQuote } from "./DetailParts";
import { postAwardItems, type PostAwardKind } from "@/lib/postAward";

const KIND_ICONS: Record<PostAwardKind, LucideIcon> = {
  activity: CalendarCheck,
  duplicate: Copy,
  grade: GraduationCap,
  leave: CalendarX2,
  report: FileText,
};

export function PostAwardSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const items = postAwardItems(scholarship);
  if (items.length === 0) return null;

  return (
    <DetailSection title="받은 뒤 지킬 것" note="선발 후 재단과 지켜야 하는 약속이에요">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {items.map((item, index) => {
            const Icon = KIND_ICONS[item.kind];
            return (
              <DetailItem key={index} icon={<Icon className="h-5 w-5" />} title={item.title}>
                {item.detail && <p className={ITEM_TEXT}>{item.detail}</p>}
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
