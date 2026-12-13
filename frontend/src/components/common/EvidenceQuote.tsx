import { BookOpenText, ExternalLink } from "lucide-react";
import { sourceLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

interface EvidenceQuoteProps { quote?: string | null; source?: string | null; file?: string | null; page?: number | string | null; href?: string | null; title?: string; variant?: "quote" | "field"; bare?: boolean }

export function EvidenceQuote({ quote, source, file, page, href, title = "공고 원문 근거", variant = "quote", bare = false }: EvidenceQuoteProps) {
  const field = variant === "field";
  const heading = field
    ? <div className="mb-1.5 flex min-h-5 items-center gap-1.5 text-xs font-bold text-purple-800"><BookOpenText className="h-4 w-4" />{title}</div>
    : <div className="mb-2 flex items-center gap-2 text-xs font-bold text-purple-800"><BookOpenText className="h-4 w-4" />{title}</div>;
  const content = (
    <div className={cn(field && "flex h-full flex-col")}>
    {field && !bare && heading}
    <figure className={cn("border border-purple-100 bg-purple-50/60 transition-colors group-hover:border-purple-300 group-hover:bg-purple-50", field ? "min-h-10 flex-1 rounded-lg px-3 py-2" : "rounded-xl p-4")}>
      {!field && heading}
      <blockquote className="text-wrap-ko text-sm leading-6 text-slate-700">{quote || "확인할 수 있는 원문 근거가 없습니다."}</blockquote>
      {(source || file || page) && <figcaption className="text-wrap-ko mt-2 flex flex-wrap items-center justify-end gap-x-1 text-xs text-slate-500" title={file ?? undefined}>{sourceLabel(file)}{page && !/\.hwpx?$/i.test(file ?? "") ? ` ${page}쪽` : ""}{href && <span className="ml-1 inline-flex items-center gap-0.5 font-semibold text-brand">원문 열기 <ExternalLink className="h-3 w-3" /></span>}</figcaption>}
    </figure>
    </div>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className={cn("group block", bare && "h-full")} title={file && /\.hwpx?$/i.test(file) ? "원문 파일 열기" : "원문 PDF 해당 페이지 열기"}>{content}</a> : content;
}
