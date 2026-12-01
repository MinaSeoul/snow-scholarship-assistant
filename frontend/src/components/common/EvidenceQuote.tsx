import { BookOpenText, ExternalLink } from "lucide-react";
import { sourceLabel } from "@/lib/format";

interface EvidenceQuoteProps { quote?: string | null; source?: string | null; file?: string | null; page?: number | string | null; href?: string | null; title?: string }

export function EvidenceQuote({ quote, source, file, page, href, title = "공고 원문 근거" }: EvidenceQuoteProps) {
  const content = (
    <figure className="rounded-xl border border-purple-100 bg-purple-50/60 p-4 transition-colors group-hover:border-purple-300 group-hover:bg-purple-50">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold text-purple-800"><BookOpenText className="h-4 w-4" />{title}</div>
      <blockquote className="text-wrap-ko text-sm leading-6 text-slate-700">{quote || "확인할 수 있는 원문 근거가 없습니다."}</blockquote>
      {(source || file || page) && <figcaption className="text-wrap-ko mt-2 flex flex-wrap items-center gap-x-1 text-xs text-slate-500" title={file ?? undefined}>{sourceLabel(file)}{page ? ` ${page}쪽` : ""}{href && <span className="ml-1 inline-flex items-center gap-0.5 font-semibold text-brand">원문 열기 <ExternalLink className="h-3 w-3" /></span>}</figcaption>}
    </figure>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className="group block" title="원문 PDF 해당 페이지 열기">{content}</a> : content;
}
