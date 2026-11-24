import { BookOpenText } from "lucide-react";

interface EvidenceQuoteProps { quote?: string | null; source?: string | null; file?: string | null; page?: number | string | null; href?: string | null }

export function EvidenceQuote({ quote, source, file, page, href }: EvidenceQuoteProps) {
  const content = (
    <figure className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 transition-colors group-hover:border-blue-300 group-hover:bg-blue-50">
      <div className="mb-2 flex items-center gap-2 text-xs font-bold text-blue-800"><BookOpenText className="h-4 w-4" />공고 원문 근거</div>
      <blockquote className="text-wrap-ko text-sm leading-6 text-slate-700">{quote || "확인할 수 있는 원문 근거가 없습니다."}</blockquote>
      {(source || file || page) && <figcaption className="text-wrap-ko mt-2 text-xs text-slate-500">{file || source || "출처 미상"}{source && file ? ` · ${source}` : ""}{page ? ` · ${page}쪽` : ""}</figcaption>}
    </figure>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className="group block" title="원문 PDF 해당 페이지 열기">{content}</a> : content;
}
