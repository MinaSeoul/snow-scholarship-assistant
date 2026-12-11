import { Clock } from "lucide-react";
import type { DocumentItem, DocumentsResult } from "@/api/client";
import { CollapsibleCard, DetailCard, DetailRow, DetailSection, TextLink } from "@/components/common/DetailParts";
import { formatKoreanDate, isPlaceholderDocument, safeUrl } from "@/lib/format";

function splitName(name: string): { title: string; detail: string | null } {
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

function groupByDate(items: DocumentItem[]): DateGroup[] {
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

function sourceText(item: DocumentItem): string {
  if (item.kind === "self") return "직접 준비";
  if (item.kind === "issuer" && item.issuer) return `${item.issuer.where} 발급`;
  return "발급처 확인";
}

function DocumentRow({ item }: { item: DocumentItem }) {
  const { title, detail } = splitName(item.name);
  const issuer = item.kind === "issuer" ? item.issuer : null;
  const url = safeUrl(issuer?.url);
  return (
    <DetailRow label={sourceText(item)} side={url && <TextLink href={url}>발급처 열기</TextLink>}>
      <p className="text-wrap-ko font-bold leading-6 text-slate-900">{title}</p>
      {detail && <p className="text-wrap-ko text-sm leading-6 text-slate-600">{detail}</p>}
      {issuer?.how && <p className="text-wrap-ko text-xs leading-5 text-slate-500">{issuer.how}</p>}
      {item.kind === "unknown_issuer" && <p className="text-xs leading-5 text-slate-500">발급 방법은 공고 원문에서 확인해 주세요</p>}
    </DetailRow>
  );
}

function DocumentGroup({ label, items, defaultOpen }: { label: string; items: DocumentItem[]; defaultOpen: boolean }) {
  return (
    <CollapsibleCard label={label} labelClassName={label === "필수" ? "text-primary" : undefined} title={`${label} 서류 ${items.length}개`} defaultOpen={defaultOpen}>
      <div className="divide-y divide-slate-100">
        {groupByDate(items).map(({ title, items: group }) => (
          <div key={title ?? "all"}>
            {title && (
              <h3 className="flex items-center gap-1.5 border-b border-slate-100 bg-purple-50 px-4 py-2 text-xs font-bold text-slate-700 sm:px-5">
                {title !== "미리 준비할 서류" && <Clock className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />}{title}
              </h3>
            )}
            <ul className="divide-y divide-slate-100">
              {group.map((item, index) => <DocumentRow key={`${item.name}-${index}`} item={item} />)}
            </ul>
          </div>
        ))}
      </div>
    </CollapsibleCard>
  );
}

export function DocumentsSection({ documents }: { documents: DocumentsResult | null }) {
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
  const required = items.filter((item) => item.required);
  const optional = items.filter((item) => !item.required);

  return (
    <DetailSection title="제출 서류" note={documents.closed ? "마감된 공고예요" : undefined}>
      <div className="space-y-3">
        {required.length > 0 && <DocumentGroup label="필수" items={required} defaultOpen />}
        {optional.length > 0 && <DocumentGroup label="선택" items={optional} defaultOpen={required.length === 0} />}
      </div>
    </DetailSection>
  );
}
