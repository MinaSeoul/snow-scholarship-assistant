import { BookOpenText } from "lucide-react";

interface EvidenceQuoteProps { quote?: string | null; source?: string | null; page?: number | string | null }

export function EvidenceQuote({ quote, source, page }: EvidenceQuoteProps) {
  return (
    <figure className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold text-blue-800"><BookOpenText className="h-4 w-4" />공고 원문 근거</div>
      <blockquote className="text-sm leading-6 text-slate-700">{quote || "확인할 수 있는 원문 근거가 없습니다."}</blockquote>
      {(source || page) && <figcaption className="mt-2 text-xs text-slate-500">{source || "출처 미상"}{page ? ` · ${page}쪽` : ""}</figcaption>}
    </figure>
  );
}
