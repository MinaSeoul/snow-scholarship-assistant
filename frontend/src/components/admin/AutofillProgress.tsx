import { Check, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ExtractStep } from "@/api/client";
import { cn } from "@/lib/utils";

const STEPS: { key: ExtractStep; label: string; weight: number }[] = [
  { key: "read", label: "파일 읽기", weight: 10 },
  { key: "dates", label: "일정", weight: 25 },
  { key: "conditions", label: "자격 조건", weight: 28 },
  { key: "body", label: "공고 본문", weight: 25 },
  { key: "post_award", label: "받은 뒤 지킬 것", weight: 10 },
];

export function AutofillProgress({ active, finished, steps, onCancel, onClose }: { active: boolean; finished: boolean; steps: ExtractStep[]; onCancel: () => void; onClose: () => void }) {
  const [shown, setShown] = useState(0);
  const done = STEPS.filter((s) => steps.includes(s.key)).reduce((sum, s) => sum + s.weight, 0);

  useEffect(() => {
    if (!active) return;
    if (!steps.length) setShown(0);
    const next = Math.max(0, ...STEPS.filter((s) => !steps.includes(s.key)).map((s) => s.weight));
    const limit = Math.min(98, done + next * 0.9);
    const timer = window.setInterval(() => setShown((now) => Math.max(now, done) + Math.max(0, limit - Math.max(now, done)) * 0.02), 200);
    return () => window.clearInterval(timer);
  }, [active, done, steps]);

  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(onClose, 1200);
    return () => window.clearTimeout(timer);
  }, [finished]);

  const open = active || finished;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  if (!open) return null;
  const percent = finished ? 100 : Math.floor(shown);

  return (
    <dialog
      ref={dialog}
      aria-label="공고 자동 채우기"
      onCancel={(e) => {
        e.preventDefault();
        if (active) onCancel();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-white p-6"
    >
      <div className="mx-auto flex h-full w-full max-w-xl flex-col items-center justify-center">
        <p className="text-6xl font-bold tabular-nums text-brand">{percent}%</p>
        <p role="status" className="mt-4 flex items-center gap-2 text-xl font-bold">
          {finished ? <Check className="h-5 w-5 text-brand" /> : <Loader2 className="h-5 w-5 animate-spin text-brand" />}
          {finished ? "자동 채우기 완료" : "공고를 읽고 있어요"}
        </p>
        <div role="progressbar" aria-label="자동 채우기 진행률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-8 h-3 w-full overflow-hidden rounded-full bg-purple-100">
          <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
        <ul className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm font-semibold">
          {STEPS.map((s) => {
            const ok = finished || steps.includes(s.key);
            return <li key={s.key} className={cn("flex items-center gap-1", ok ? "text-brand" : "text-slate-400")}><Check className={cn("h-4 w-4", !ok && "opacity-30")} />{s.label}</li>;
          })}
        </ul>
        <Button type="button" variant="outline" disabled={!active} onClick={onCancel} className={cn("mt-10", !active && "invisible")}>취소</Button>
      </div>
    </dialog>
  );
}
