import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const INPUT = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft";

export const TEXTAREA = cn(INPUT, "h-auto min-h-20 resize-none py-2 leading-6 [field-sizing:content]");

export const LONG_TEXTAREA = cn(TEXTAREA, "min-h-56 max-h-[32rem] overflow-y-auto");

export function CheckBadge({ text }: { text?: string | false }) {
  return text ? <span className="ml-1.5 rounded bg-purple-50 px-1.5 py-0.5 text-[11px] font-semibold text-purple-700">{text}</span> : null;
}

export function Field({ label, hint, required, check, children }: { label: string; hint?: string; check?: string | false; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}{required && <span className="text-ineligible"> *</span>}<CheckBadge text={check} /></span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}
