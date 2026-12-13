import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type CheckChoice = "met" | "unmet";

export function PassChoice({ labels, value, busy, onChange }: {
  labels: Record<CheckChoice, string>;
  value: CheckChoice | null;
  busy?: boolean;
  onChange: (value: CheckChoice | null) => void;
}) {
  return (
    <div role="radiogroup" className="mt-2.5 grid w-full max-w-72 grid-cols-2 overflow-hidden rounded-lg border border-line bg-white">
      {(["met", "unmet"] as const).map((choice) => {
        const selected = value === choice;
        return (
          <button
            key={choice}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={busy}
            onClick={() => onChange(selected ? null : choice)}
            className={cn(
              "inline-flex h-9 items-center justify-center gap-1 whitespace-nowrap px-2 text-sm font-bold transition-colors first:border-r first:border-line focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-purple-300 disabled:opacity-50",
              selected
                ? choice === "met" ? "bg-eligible-soft text-eligible" : "bg-ineligible-soft text-ineligible"
                : "text-slate-500 hover:bg-purple-50 hover:text-slate-800",
            )}
          >
            {selected && <Check className="h-4 w-4" strokeWidth={2.75} aria-hidden />}
            {labels[choice]}
          </button>
        );
      })}
    </div>
  );
}
