import { Download } from "lucide-react";
import { attachmentUrl, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailRow, DetailSection, TextLink } from "@/components/common/DetailParts";
import { safeUrl } from "@/lib/format";

export function FormsSection({ scholarship }: { scholarship: ScholarshipDetail }) {
  const forms = scholarship.application?.forms ?? [];
  if (forms.length === 0) return null;
  return (
    <DetailSection title="지원 양식">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {forms.map((form, index) => {
            const href = safeUrl(form.download_url) ?? attachmentUrl(scholarship, form.raw_file, null, true);
            return (
              <DetailRow
                key={`${form.name}-${index}`}
                label={form.required ? "필수" : "선택"}
                labelClassName={form.required ? "font-bold text-primary" : undefined}
                side={href ? <TextLink href={href} download><Download className="mr-0.5 h-3.5 w-3.5" aria-hidden />양식 다운로드</TextLink> : <span className="text-slate-500">공고 원문에서 확인</span>}
              >
                <p className="text-wrap-ko font-bold leading-6 text-slate-900">{form.name}</p>
              </DetailRow>
            );
          })}
        </ul>
      </DetailCard>
    </DetailSection>
  );
}
