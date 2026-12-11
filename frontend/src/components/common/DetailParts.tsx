import { SectionTitle } from "@/components/common/SectionTitle";
import { ArrowUpRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { sourceLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export function DetailSection({ title, note, children }: { title: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-9">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <SectionTitle>{title}</SectionTitle>
        {note && <p className="text-wrap-ko text-xs text-slate-500">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export function DetailCard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-xl border bg-white", className)}>{children}</div>;
}

export function CollapsibleCard({ label, labelClassName, title, defaultOpen = true, children }: { label: string; labelClassName?: string; title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <DetailCard>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3.5 text-left transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:px-5"
      >
        <span className={cn("hidden text-xs font-bold text-slate-600 sm:block", labelClassName)}>{label}</span>
        <span className="font-bold text-slate-900">{title}</span>
        <span className="text-xs font-bold text-primary">{open ? "접기" : "펼치기"}</span>
      </button>
      {open && <div className="border-t border-slate-100">{children}</div>}
    </DetailCard>
  );
}

export function CollapsibleRow({ title, open, onToggle, children }: { title: ReactNode; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300 sm:px-5"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-bold text-slate-900">{title}</span>
          <span className="shrink-0 text-xs font-bold text-primary">{open ? "접기" : "펼치기"}</span>
        </button>
      </h3>
      {open && <div className="px-4 pb-5 pt-1 sm:px-5">{children}</div>}
    </section>
  );
}

export function DetailRow({ label, labelClassName, side, children }: { label: string; labelClassName?: string; side?: ReactNode; children: ReactNode }) {
  return (
    <li className="grid gap-x-4 gap-y-1.5 p-4 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:px-5">
      <p className={cn("text-xs font-semibold leading-6 text-slate-500", labelClassName)}>{label}</p>
      <div className="min-w-0">{children}</div>
      {side && <div className="text-xs leading-6 sm:text-right">{side}</div>}
    </li>
  );
}

export function TextLink({ href, children, download }: { href: string; children: ReactNode; download?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 whitespace-nowrap font-bold text-primary hover:underline">
      {children}
      {!download && <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
    </a>
  );
}

export function SourceLink({ file, page, href }: { file?: string | null; page?: number | string | null; href?: string | null }) {
  if (!file && !page) return null;
  const label = `${sourceLabel(file)}${page ? ` ${page}쪽` : ""}`;
  return href ? <TextLink href={href}>{label}</TextLink> : <span className="whitespace-nowrap text-slate-500">{label}</span>;
}

export function Quote({ text }: { text?: string | null }) {
  if (!text) return null;
  return <p className="text-wrap-ko mt-0.5 text-xs leading-5 text-slate-500">“{text}”</p>;
}
