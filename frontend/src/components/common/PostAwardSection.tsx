import { attachmentUrl, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailRow, DetailSection, Quote, SourceLink } from "./DetailParts";
import { POST_AWARD_KIND_LABELS, postAwardItems } from "@/lib/postAward";

export function PostAwardSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const items = postAwardItems(scholarship);
  if (items.length === 0) return null;

  return (
    <DetailSection title="받은 뒤 지킬 것" note="선발 후 재단과 지켜야 하는 약속이에요">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {items.map((item) => (
            <DetailRow
              key={item.key}
              label={POST_AWARD_KIND_LABELS[item.kind]}
              side={item.evidence && <SourceLink file={item.file} page={item.page} href={attachmentUrl(scholarship, item.file, item.page)} />}
            >
              <p className="text-wrap-ko font-bold leading-6 text-slate-900">{item.title}</p>
              {item.detail && <p className="text-wrap-ko text-sm leading-6 text-slate-700">{item.detail}</p>}
              {item.penalty && <p className="text-xs font-bold leading-5 text-ineligible">어기면 반환·자격 정지 등 불이익이 있어요</p>}
              <Quote text={item.evidence} />
            </DetailRow>
          ))}
        </ul>
      </DetailCard>
    </DetailSection>
  );
}
