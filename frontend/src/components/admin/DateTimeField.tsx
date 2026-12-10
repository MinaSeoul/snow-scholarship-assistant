import { CheckBadge, INPUT } from "@/components/admin/FormParts";

export function DateTimeField({ label, value, check, onChange }: { label: string; value: string; check?: string | false; onChange: (value: string) => void }) {
  const [date = "", time = ""] = value.split("T");
  const change = (d: string, t: string) => onChange(t ? `${d}T${t}` : d);

  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-bold text-slate-600">{label}<CheckBadge text={check} /></legend>
      <div className="grid grid-cols-[3fr_2fr] gap-2">
        <input type="date" className={INPUT} value={date} onChange={(e) => change(e.target.value, time)} aria-label={`${label} 날짜`} />
        <input type="time" className={INPUT} value={time} onChange={(e) => change(date, e.target.value)} aria-label={`${label} 시각`} />
      </div>
    </fieldset>
  );
}
