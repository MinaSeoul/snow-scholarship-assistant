import { Count } from "@/components/common/SectionTitle";
import { Clock, FileText } from "lucide-react";
import { attachmentUrl, type DocumentItem, type DocumentsResult, type ScholarshipDetail } from "@/api/client";
import { DetailCard, DetailItem, DetailSection, ItemFact, TextLink } from "@/components/common/DetailParts";
import { documentLabel, formatKoreanDate, isPlaceholderDocument, safeUrl } from "@/lib/format";

export function splitName(name: string): { title: string; detail: string | null } {
  const [head, ...tail] = name.trim().split(" / ");
  if (tail.length === 1 && head.split("(").length === head.split(")").length) {
    const inner = splitName(head);
    return { title: inner.title, detail: [inner.detail, tail[0]].filter(Boolean).join(" · ") };
  }
  const match = name.trim().match(/^([^()]+?)\s*\((.+)\)$/);
  if (!match) return { title: name, detail: null };
  let depth = 0;
  for (const char of match[2]) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth < 0) return { title: name, detail: null };
  }
  return { title: match[1], detail: match[2] };
}

const SLOW_ISSUERS = new Set(["kosaf-income-bracket", "single-parent-cert", "employment-cert", "care-facility-cert"]);

function isSlow(item: DocumentItem): boolean {
  return item.issuer != null && SLOW_ISSUERS.has(item.issuer.id);
}

interface DateGroup {
  title: string | null;
  items: DocumentItem[];
}

export function groupByDate(items: DocumentItem[]): DateGroup[] {
  const dated = new Map<string, DocumentItem[]>();
  const rest: DocumentItem[] = [];
  for (const item of items) {
    if (!item.start_by || item.late || isSlow(item)) {
      rest.push(item);
      continue;
    }
    const key = `${item.start_by}|${item.issuer?.lead_days ? "신청" : "발급"}`;
    dated.set(key, [...(dated.get(key) ?? []), item]);
  }
  if (dated.size === 0) return [{ title: null, items }];
  const groups: DateGroup[] = [...dated]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => {
      const [date, action] = key.split("|");
      return { title: `${formatKoreanDate(date)}까지 ${action}`, items: group };
    });
  if (rest.length > 0) groups.push({ title: "미리 준비할 서류", items: rest });
  return groups;
}

function howText(item: DocumentItem): string {
  if (item.kind === "issuer" && item.issuer) return item.issuer.how || `${item.issuer.where} 발급`;
  return "공고 원문에서 확인해 주세요";
}

function fileUrl(scholarship: ScholarshipDetail, name: string): string | null {
  const form = scholarship.application?.forms?.find((f) => name.includes(f.name.replace(/\s*양식$/, "")));
  return form ? safeUrl(form.download_url) ?? attachmentUrl(scholarship, form.raw_file) : null;
}

function DocumentRow({ item, scholarship }: { item: DocumentItem; scholarship: ScholarshipDetail }) {
  const { title, detail } = splitName(documentLabel(item.name));
  const file = fileUrl(scholarship, item.name);
  const url = item.kind === "issuer" ? safeUrl(item.issuer?.url) : null;
  return (
    <DetailItem icon={<FileText className="h-5 w-5" />} title={title} href={file ?? url} side={file ? <TextLink href={file}>양식</TextLink> : url && <TextLink href={url}>발급처</TextLink>}>
      {detail && <ItemFact label="안내">{detail}</ItemFact>}
      {item.kind !== "self" && <ItemFact label="발급">{howText(item)}</ItemFact>}
    </DetailItem>
  );
}

export function GroupLabel({ label, count }: { label: string; count: number }) {
  return <span className="text-sm font-bold text-ink-sub">{label} <Count>{count}개</Count></span>;
}

function DocumentGroup({ label, items, scholarship, showLabel }: { label: string; items: DocumentItem[]; scholarship: ScholarshipDetail; showLabel: boolean }) {
  return (
    <div>
      {showLabel && <h3 className="mb-2 px-4 text-right sm:px-5"><GroupLabel label={label} count={items.length} /></h3>}
      <DetailCard className="divide-y divide-slate-100">
        {groupByDate(items).map(({ title, items: group }) => (
          <div key={title ?? "all"}>
            {title && (
              <h4 className="flex items-center gap-1.5 px-4 pt-4 text-[13px] font-bold text-purple-600 sm:px-5">
                {title !== "미리 준비할 서류" && <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />}{title}
              </h4>
            )}
            <ul className="divide-y divide-slate-100">
              {group.map((item, index) => <DocumentRow key={`${item.name}-${index}`} item={item} scholarship={scholarship} />)}
            </ul>
          </div>
        ))}
      </DetailCard>
    </div>
  );
}

export function DocumentsSection({ documents, scholarship }: { documents: DocumentsResult | null; scholarship: ScholarshipDetail }) {
  const items = documents?.documents.filter((d) => !isPlaceholderDocument(d.name)) ?? [];
  if (!documents || items.length === 0) {
    return (
      <DetailSection title="제출 서류">
        <DetailCard className="p-4 text-sm text-slate-600 sm:px-5">
          {documents ? "이 공고에는 제출 서류 정보가 아직 없어요." : "제출 서류 정보를 불러오지 못했어요."} 공고 원문에서 확인해 주세요.
        </DetailCard>
      </DetailSection>
    );
  }
  const groups = [
    { label: "필수", items: items.filter((item) => item.required) },
    { label: "선택", items: items.filter((item) => !item.required) },
  ].filter((group) => group.items.length > 0);

  return (
    <DetailSection
      title="제출 서류"
      note={<>{documents.closed && "마감된 공고예요 · "}<GroupLabel label={groups[0].label} count={groups[0].items.length} /></>}
    >
      <div className="space-y-5">
        {groups.map((group, index) => <DocumentGroup key={group.label} {...group} scholarship={scholarship} showLabel={index > 0} />)}
      </div>
    </DetailSection>
  );
}
