import { Count } from "@/components/common/SectionTitle";
import { ArrowUpRight, Clock } from "lucide-react";
import type { DocumentItem, DocumentsResult } from "@/api/client";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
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

/** 서류 한 줄: 체크 상자 모양 + 이름·조건 칩 + 발급 방법(작은 글씨) + 발급처 버튼 */
function DocumentRow({ item }: { item: DocumentItem }) {
  const { title, detail } = splitName(item.name);
  const issuer = item.kind === "issuer" ? item.issuer : null;
  const url = safeUrl(issuer?.url);
  return (
    <li className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="text-wrap-ko text-[15px] font-bold leading-7 text-slate-900">
          {title}
          {detail && <span className="ml-1.5 inline-block rounded-md bg-slate-100 px-2 py-0.5 align-middle text-xs font-semibold leading-4 text-slate-700">{detail}</span>}
          <span className="ml-1.5 align-middle text-xs font-medium text-slate-500">{sourceText(item)}</span>
        </p>
        {issuer?.how && <p className="text-wrap-ko text-[13px] leading-5 text-slate-500">{issuer.how}</p>}
        {item.kind === "unknown_issuer" && <p className="text-[13px] leading-5 text-slate-500">발급 방법은 공고 원문에서 확인해 주세요</p>}
      </div>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg bg-purple-50 px-3 text-[13px] font-bold text-primary hover:underline">
          발급처<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </a>
      )}
    </li>
  );
}

function DocumentGroup({ label, items }: { label?: string; items: DocumentItem[] }) {
  return (
    <div>
      {label && <h3 className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-[13px] font-bold text-slate-700 sm:px-5">{label}</h3>}
      {groupByDate(items).map(({ title, items: group }) => (
        <div key={title ?? "all"}>
          {title && (
            <h4 className="flex items-center gap-1.5 border-b border-slate-100 bg-purple-50 px-4 py-2 text-[13px] font-bold text-purple-600 sm:px-5">
              {title !== "미리 준비할 서류" && <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />}{title}
            </h4>
          )}
          <ul className="divide-y divide-slate-100">
            {group.map((item, index) => <DocumentRow key={`${item.name}-${index}`} item={item} />)}
          </ul>
        </div>
      ))}
    </div>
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
    <DetailSection
      title="제출 서류"
      note={
        <span className="text-sm">
          {documents.closed && "마감된 공고예요 · "}
          {required.length > 0 && <>필수 <Count>{required.length}개</Count></>}
          {required.length > 0 && optional.length > 0 && " · "}
          {optional.length > 0 && <>선택 <Count>{optional.length}개</Count></>}
        </span>
      }
    >
      <DetailCard className="divide-y divide-slate-100">
        {required.length > 0 && <DocumentGroup label={optional.length > 0 ? "필수" : undefined} items={required} />}
        {optional.length > 0 && <DocumentGroup label="선택" items={optional} />}
      </DetailCard>
    </DetailSection>
  );
}
