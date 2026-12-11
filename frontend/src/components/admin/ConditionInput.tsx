import { INPUT } from "@/components/admin/FormParts";
import { conditionSuffix, isAttachedSuffix } from "@/lib/admin/preview";
import { cn } from "@/lib/utils";

interface ConditionInputProps {
  condition: { field?: string; op: string; unit?: string | null };
  value: string;
  onChange: (value: string) => void;
  label: string;
  maxLength?: number;
}

export function ConditionInput({ condition, value, onChange, label, maxLength }: ConditionInputProps) {
  const suffix = conditionSuffix(condition);
  if (!suffix) {
    return (
      <textarea
        className={cn(INPUT, "h-auto min-h-10 flex-1 resize-none py-2 leading-6 [field-sizing:content]")}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(condition.op === "manual" ? e.target.value : e.target.value.replace(/\n/g, " "))}
        aria-label={`${label} 기준값`}
      />
    );
  }
  const attached = isAttachedSuffix(suffix);
  return (
    <label className={cn(INPUT, "flex h-auto min-h-10 flex-1 cursor-text items-start py-2 leading-6 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand-soft")}>
      <input
        className="min-w-[1ch] max-w-full shrink-0 bg-transparent leading-6 outline-none [field-sizing:content]"
        size={Math.max(1, value.length)}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${label} 기준값 (${suffix})`}
      />
      <span className={cn("text-wrap-ko min-w-0", !attached && "ml-1")}>{suffix}</span>
    </label>
  );
}
