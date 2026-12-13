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
        {note && <p className="text-wrap-ko pr-4 text-sm text-slate-500 sm:pr-5">{note}</p>}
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

export const ITEM_TEXT = "text-wrap-ko text-sm font-medium leading-6 text-slate-600";

export function DetailItem({ icon, iconClassName = "text-primary", title, aside, side, href, children }: {
  icon: ReactNode;
  iconClassName?: string;
  title: ReactNode;
  aside?: ReactNode;
  side?: ReactNode;
  href?: string | null;
  children?: ReactNode;
}) {
  return (
    <li className={cn("flex gap-3 px-4 py-4 sm:px-5", href && "relative transition-colors hover:bg-purple-50")}>
      <span aria-hidden className={cn("grid h-7 w-6 shrink-0 place-items-center text-lg font-extrabold", iconClassName)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 className="text-wrap-ko text-[15px] font-semibold leading-7 text-ink-sub">
          <b className="text-[17px] font-bold text-slate-900">{href ? <a href={href} target="_blank" rel="noreferrer" className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-purple-300">{title}</a> : title}</b>
          {aside && <><span aria-hidden className="mx-2.5 inline-block h-3 w-px bg-purple-300" />{aside}</>}
        </h3>
        {children}
      </div>
      {side !== undefined && <div className="relative z-10 min-w-[4rem] shrink-0 self-start text-right text-sm leading-7">{side}</div>}
    </li>
  );
}

export function ItemFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className={cn(ITEM_TEXT, "mt-0.5 flex gap-2.5")}>
      <span className="flex h-6 shrink-0 items-center gap-2.5 text-slate-500">{label}<span aria-hidden className="h-3 w-px bg-purple-300" /></span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function SourceQuote({ source, quote }: { source?: ReactNode; quote?: string | null }) {
  if (!quote && !source) return null;
  return (
    <p className={cn(ITEM_TEXT, "mt-1")}>
      {source}
      {quote && source && " · "}
      {quote && <>“{quote}”</>}
    </p>
  );
}

export function TextLink({ href, children, download }: { href: string; children: ReactNode; download?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 whitespace-nowrap text-sm font-bold text-primary hover:underline">
      {children}
      {!download && <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
    </a>
  );
}

export function SourceLink({ file, page, href }: { file?: string | null; page?: number | string | null; href?: string | null }) {
  if (!file && !page) return null;
  const label = `${sourceLabel(file)}${page && !/\.hwpx?$/i.test(file ?? "") ? ` ${page}쪽` : ""}`;
  return href ? <TextLink href={href}>{label}</TextLink> : <span className="whitespace-nowrap text-sm text-slate-500">{label}</span>;
}
