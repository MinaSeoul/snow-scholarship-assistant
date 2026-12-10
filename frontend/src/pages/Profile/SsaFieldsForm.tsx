/**
 * SSA에서 직접 입력하는 프로필 항목 (포털이 주지 않는 항목만).
 *
 * 포털 연동 항목(학적·성적 등)은 여기서 고칠 수 없다. 서버(PUT /profile/edits)도 포털 항목을 보내면 403으로 거절한다.
 * 저장하면 판정·목록·알림이 바로 이 값을 쓴다.
 */
import { Check, PenLine, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, profileApi, type ProfileEdits, type StudentProfile } from "@/api/client";
import { Button } from "@/components/ui/button";
import { FIELD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

const SPECIAL_STATUS_OPTIONS = ["다자녀", "국가보훈", "장애", "다문화", "한부모가족", "기초생활수급", "차상위"] as const;
const INCOME_OPTIONS = [...Array.from({ length: 11 }, (_, i) => ({ value: String(i), label: `${i}구간` })), { value: "11", label: "정보 없음" }];
const LABELS: Record<string, string> = { ...FIELD_LABELS, housing_type: "주거 형태" };

/** 입력 칸 값(문자열) ↔ 프로필 값 */
type Draft = {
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

function toDraft(student: StudentProfile): Draft {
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

function toValues(draft: Draft): Record<string, unknown> {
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

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft";

function Field({ label, hint, edited, children, className }: { label: string; hint?: string; edited?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600">
        {label}
        {edited && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">직접 입력함</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

interface SsaFieldsFormProps {
  student: StudentProfile;
  edits: ProfileEdits | null;
  onSaved: (next: ProfileEdits) => Promise<void> | void;
}

export function SsaFieldsForm({ student, edits, onSaved }: SsaFieldsFormProps) {
  const initial = useMemo(() => toDraft(student), [student]);
  const [draft, setDraft] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(initial), [initial]);

  const ssaFields = edits?.ssa_fields ?? [];
  const edited = new Set(edits?.edited ?? []);
  const current = toValues(initial);
  const next = toValues(draft);
  // 바뀐 SSA 항목만 보낸다 (포털 항목은 처음부터 보내지 않는다)
  const changes = Object.fromEntries(
    Object.entries(next).filter(([key, value]) => ssaFields.includes(key) && !same(value, current[key])),
  );
  const dirty = Object.keys(changes).length > 0;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await profileApi.saveEdits(student.student_id, changes);
      await onSaved(result);
      setSaved(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="surface mt-5 overflow-hidden" aria-labelledby="ssa-fields-title">
      <div className="flex flex-wrap items-center gap-3 border-b bg-slate-50/70 px-5 py-4">
        <PenLine className="h-4 w-4 text-primary" />
        <h2 id="ssa-fields-title" className="font-extrabold">SSA에서 직접 입력하는 정보</h2>
        <span className="text-xs text-slate-400">
          학교 포털이 주지 않는 항목이에요. 저장하면 자격 판정에 바로 반영돼요.
          {edits?.updated_at && ` · 마지막 저장 ${edits.updated_at.slice(0, 16).replace("T", " ")}`}
        </span>
      </div>
      <form className="grid gap-x-6 gap-y-5 p-5 sm:grid-cols-2 lg:grid-cols-3" onSubmit={submit}>
        <Field label={LABELS.income_bracket} hint="한국장학재단 학자금 지원구간" edited={edited.has("income_bracket")}>
          <select className={INPUT} value={draft.income_bracket} onChange={(e) => set("income_bracket", e.target.value)}>
            <option value="">미입력</option>
            {INCOME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label={LABELS.employed} edited={edited.has("employed")}>
          <select className={INPUT} value={draft.employed} onChange={(e) => set("employed", e.target.value as Draft["employed"])}>
            <option value="">미입력</option>
            <option value="false">미재직</option>
            <option value="true">재직</option>
          </select>
        </Field>
        <Field label={LABELS.admission_type} edited={edited.has("admission_type")}>
          <input className={INPUT} list="ssa-admission-types" value={draft.admission_type} onChange={(e) => set("admission_type", e.target.value)} placeholder="예: 신입, 편입" />
          <datalist id="ssa-admission-types">
            <option value="신입" />
            <option value="편입" />
            <option value="부모모두외국인전형" />
          </datalist>
        </Field>
        <Field label={LABELS.nationality} edited={edited.has("nationality")}>
          <input className={INPUT} value={draft.nationality} onChange={(e) => set("nationality", e.target.value)} placeholder="예: 대한민국" />
        </Field>
        <Field label={LABELS.hometown_region} hint="시·도와 시·군·구까지만 적어 주세요" edited={edited.has("hometown_region")}>
          <input className={INPUT} value={draft.hometown_region} onChange={(e) => set("hometown_region", e.target.value)} placeholder="예: 강원특별자치도 고성군" />
        </Field>
        <Field label={LABELS.housing_type} edited={edited.has("housing_type")}>
          <input className={INPUT} list="ssa-housing-types" value={draft.housing_type} onChange={(e) => set("housing_type", e.target.value)} placeholder="예: 자취" />
          <datalist id="ssa-housing-types">
            <option value="자취" />
            <option value="기숙사" />
            <option value="본가" />
          </datalist>
        </Field>
        <Field label={LABELS.activities} hint="쉼표로 구분해요. 비우면 미입력이에요" edited={edited.has("activities")} className="sm:col-span-2 lg:col-span-3">
          <input className={INPUT} value={draft.activities} onChange={(e) => set("activities", e.target.value)} placeholder="예: 교내 멘토링, 교내 동아리" />
        </Field>
        <fieldset className="sm:col-span-2 lg:col-span-3">
          <legend className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600">
            {LABELS.special_status}
            {edited.has("special_status") && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">직접 입력함</span>}
          </legend>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-1.5 text-sm text-slate-600">
              <input type="radio" name="special-status-mode" checked={draft.special_status_mode === "unset"} onChange={() => set("special_status_mode", "unset")} />
              미입력
            </label>
            <label className="inline-flex items-center gap-1.5 text-sm text-slate-600">
              <input type="radio" name="special-status-mode" checked={draft.special_status_mode === "set"} onChange={() => set("special_status_mode", "set")} />
              입력 (해당하는 것만 고르기, 없으면 비워 두기)
            </label>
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
                      on ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
          <Button type="submit" disabled={!dirty || saving}>
            {saved && !dirty ? <Check className="h-4 w-4" /> : null}
            {saving ? "저장 중…" : saved && !dirty ? "저장했어요" : "저장하기"}
          </Button>
          <Button type="button" variant="outline" disabled={!dirty || saving} onClick={() => { setDraft(initial); setError(null); }}>
            <RotateCcw className="h-4 w-4" />되돌리기
          </Button>
          {dirty && <span className="text-xs text-slate-500">바뀐 항목 {Object.keys(changes).length}개</span>}
          {error && <p role="alert" className="w-full rounded-xl bg-ineligible-soft px-4 py-3 text-sm font-semibold text-ineligible">{error}</p>}
        </div>
      </form>
    </section>
  );
}
