import { useId } from "react";
import type { StudentProfile } from "@/api/client";
import { cn } from "@/lib/utils";

const SPECIAL_STATUS_OPTIONS = ["다자녀", "국가보훈", "장애", "다문화", "한부모가족", "기초생활수급", "차상위"] as const;
const INCOME_OPTIONS = [...Array.from({ length: 11 }, (_, i) => ({ value: String(i), label: `${i}구간` })), { value: "11", label: "정보 없음" }];

export const SSA_FIELD_NAMES = ["income_bracket", "employed", "admission_type", "nationality", "hometown_region", "housing_type", "activities", "special_status"] as const;
export type SsaFieldName = (typeof SSA_FIELD_NAMES)[number];

export type SsaDraft = {
  income_bracket: string;
  nationality: string;
  hometown_region: string;
  housing_type: string;
  admission_type: string;
  employed: "" | "true" | "false";
  special_status_mode: "unset" | "set";
  special_status: string[];
  activities: string;
};

export const EMPTY_DRAFT: SsaDraft = {
  income_bracket: "", nationality: "", hometown_region: "", housing_type: "", admission_type: "",
  employed: "", special_status_mode: "unset", special_status: [], activities: "",
};

export function toDraft(student: StudentProfile): SsaDraft {
  return {
    income_bracket: student.income_bracket == null ? "" : String(student.income_bracket),
    nationality: student.nationality ?? "",
    hometown_region: student.hometown_region ?? "",
    housing_type: student.housing_type ?? "",
    admission_type: student.admission_type ?? "",
    employed: student.employed == null ? "" : student.employed ? "true" : "false",
    special_status_mode: student.special_status == null ? "unset" : "set",
    special_status: [...(student.special_status ?? [])],
    activities: (student.activities ?? []).join(", "),
  };
}

export function toValues(draft: SsaDraft): Record<SsaFieldName, unknown> {
  const activities = draft.activities.split(",").map((v) => v.trim()).filter(Boolean);
  return {
    income_bracket: draft.income_bracket === "" ? null : Number(draft.income_bracket),
    nationality: draft.nationality.trim() || null,
    hometown_region: draft.hometown_region.trim() || null,
    housing_type: draft.housing_type.trim() || null,
    admission_type: draft.admission_type.trim() || null,
    employed: draft.employed === "" ? null : draft.employed === "true",
    special_status: draft.special_status_mode === "unset" ? null : SPECIAL_STATUS_OPTIONS.filter((s) => draft.special_status.includes(s)),
    activities: activities.length ? activities : null,
  };
}

export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft";

const TEXT_FIELDS: Partial<Record<SsaFieldName, { placeholder: string; options?: string[] }>> = {
  admission_type: { placeholder: "예: 신입, 편입", options: ["신입", "편입", "부모모두외국인전형"] },
  nationality: { placeholder: "예: 대한민국" },
  hometown_region: { placeholder: "예: 서울특별시 용산구" },
  housing_type: { placeholder: "예: 자취", options: ["자취", "기숙사", "본가"] },
  activities: { placeholder: "예: 교내 멘토링, 교내 동아리" },
};

export function SsaControl({ name, label, draft, set }: {
  name: SsaFieldName;
  label: string;
  draft: SsaDraft;
  set: <K extends keyof SsaDraft>(key: K, value: SsaDraft[K]) => void;
}) {
  const id = useId();
  if (name === "income_bracket") {
    return (
      <select aria-label={label} className={cn(INPUT, draft.income_bracket === "" && "text-slate-400")} value={draft.income_bracket} onChange={(e) => set("income_bracket", e.target.value)}>
        <option value="">예: 3구간</option>
        {INCOME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  if (name === "employed") {
    return (
      <select aria-label={label} className={cn(INPUT, draft.employed === "" && "text-slate-400")} value={draft.employed} onChange={(e) => set("employed", e.target.value as SsaDraft["employed"])}>
        <option value="">예: 미재직</option>
        <option value="false">미재직</option>
        <option value="true">재직</option>
      </select>
    );
  }
  if (name === "special_status") {
    return (
      <div>
        <div className="flex flex-wrap gap-3">
          {(["unset", "set"] as const).map((mode) => (
            <label key={mode} className="inline-flex items-center gap-1.5 text-sm text-slate-600">
              <input type="radio" name={id} className="accent-brand" checked={draft.special_status_mode === mode} onChange={() => set("special_status_mode", mode)} />
              {mode === "unset" ? "미입력" : "입력"}
            </label>
          ))}
        </div>
        {draft.special_status_mode === "set" && (
          <div className="mt-2 flex flex-wrap gap-2">
            {SPECIAL_STATUS_OPTIONS.map((option) => {
              const on = draft.special_status.includes(option);
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("special_status", on ? draft.special_status.filter((s) => s !== option) : [...draft.special_status, option])}
                  className={cn(
                    "h-8 rounded-full border px-3 text-xs font-bold transition-colors",
                    on ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-purple-50",
                  )}
                >
                  {option}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
  const { placeholder, options } = TEXT_FIELDS[name]!;
  return (
    <>
      <input aria-label={label} className={INPUT} list={options ? id : undefined} value={draft[name]} onChange={(e) => set(name, e.target.value)} placeholder={placeholder} />
      {options && <datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist>}
    </>
  );
}
