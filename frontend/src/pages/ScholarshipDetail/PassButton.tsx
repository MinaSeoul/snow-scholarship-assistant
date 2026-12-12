import { Square, SquareCheckBig } from "lucide-react";
import { cn } from "@/lib/utils";

export function PassButton({ label, passed, busy, onChange, tone = "met" }: {
  label: string;
  passed: boolean;
  tone?: "met" | "unmet";
  busy?: boolean;
  onChange: (passed: boolean) => void;
}) {
  const Icon = passed ? SquareCheckBig : Square;
  return (
    <button
      type="button"
      aria-pressed={passed}
      disabled={busy}
      onClick={() => onChange(!passed)}
      className={cn(
        "mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300 disabled:opacity-50",
        passed
          ? tone === "met" ? "border-eligible-line bg-eligible-soft text-eligible" : "border-ineligible-line bg-ineligible-soft text-ineligible"
          : "border-check-line bg-check-soft text-check hover:border-check-solid",
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={2.5} aria-hidden />
      {label}
    </button>
  );
}
