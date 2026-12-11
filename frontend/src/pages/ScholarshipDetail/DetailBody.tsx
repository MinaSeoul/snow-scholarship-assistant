import type { DocumentsResult, ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
import { ExtraNotesSection } from "@/components/common/NoticeExtras";
import { PostAwardSection } from "@/components/common/PostAwardSection";
import { DocumentsSection } from "./DocumentsSection";
import { FormsSection } from "./FormsSection";

export function scholarshipSubtitle(scholarship: ScholarshipDetail): string | undefined {
  return [scholarship.organization, scholarship.source === "internal" ? "교내" : "교외", scholarship.category && `${scholarship.category} 장학금`]
    .filter(Boolean)
    .join(" · ") || undefined;
}

export function DetailBody({ scholarship, documents }: { scholarship: ScholarshipDetail; documents: DocumentsResult | null }) {
  return (
    <>
      <ExtraNotesSection notes={scholarship.extra_notes} />

      <DocumentsSection documents={documents} scholarship={scholarship} />

      <FormsSection scholarship={scholarship} />

      <PostAwardSection scholarship={scholarship} />

      {scholarship.notice_text && (
        <DetailSection title="공고 내용">
          <DetailCard><p className="text-wrap-ko whitespace-pre-line break-words p-4 text-sm leading-7 text-slate-700 sm:px-5">{scholarship.notice_text}</p></DetailCard>
        </DetailSection>
      )}
    </>
  );
}
