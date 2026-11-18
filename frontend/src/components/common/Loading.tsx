import { LoaderCircle } from "lucide-react";

export function Loading({ label = "정보를 불러오고 있어요." }: { label?: string }) {
  return <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-white/70 p-8 text-sm text-slate-600" role="status"><LoaderCircle className="h-7 w-7 animate-spin text-primary" /><span>{label}</span></div>;
}
