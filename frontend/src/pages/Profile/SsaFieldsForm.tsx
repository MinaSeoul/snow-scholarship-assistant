/**
 * SSA에서 직접 입력하는 프로필 항목 (포털이 주지 않는 항목만).
 *
 * 포털 연동 항목(학적·성적 등)은 여기서 고칠 수 없다. 서버(PUT /profile/edits)도 포털 항목을 보내면 403으로 거절한다.
 * 저장하면 판정·목록·알림이 바로 이 값을 쓴다.
 */
import { RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiError, profileApi, type ProfileEdits, type StudentProfile } from "@/api/client";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
import { EMPTY_DRAFT, SsaControl, SSA_FIELD_NAMES, toValues, type SsaDraft } from "@/components/common/profile/ssaFields";
import { Button } from "@/components/ui/button";
import { FIELD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

const LABELS: Record<string, string> = { ...FIELD_LABELS, housing_type: "주거 형태" };

interface SsaFieldsFormProps {
  student: StudentProfile;
  edits: ProfileEdits;
  onSaved: (next: ProfileEdits) => Promise<void> | void;
}

export function SsaFieldsForm({ student, edits, onSaved }: SsaFieldsFormProps) {
  const [draft, setDraft] = useState<SsaDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const names = SSA_FIELD_NAMES.filter((name) => edits.ssa_fields.includes(name) && (student[name] == null || (name === "income_bracket" && student.income_bracket === 11)));
  const values = toValues(draft);
  const changes = Object.fromEntries(names.filter((name) => values[name] !== null).map((name) => [name, values[name]]));
  const dirty = Object.keys(changes).length > 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSaved(await profileApi.saveEdits(student.student_id, changes));
      setDraft(EMPTY_DRAFT);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  if (names.length === 0) return null;

  return (
    <DetailSection title="추가 정보" note="저장하면 자격 판정에 바로 반영돼요.">
      <DetailCard>
        <form className="grid gap-x-6 gap-y-5 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3" onSubmit={submit}>
          {names.map((name) => (
            <div key={name} className={cn((name === "activities" || name === "special_status") && "sm:col-span-2 lg:col-span-3")}>
              <p className="mb-1.5 text-sm font-medium text-slate-500">{LABELS[name]}</p>
              <SsaControl name={name} label={LABELS[name]} draft={draft} set={(key, value) => setDraft((d) => ({ ...d, [key]: value }))} />
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2 lg:col-span-3">
            <Button type="button" className="h-8 px-3.5 text-[13px]" variant="outline" disabled={!dirty || saving} onClick={() => { setDraft(EMPTY_DRAFT); setError(null); }}>
              <RotateCcw className="h-4 w-4" />되돌리기
            </Button>
            <Button type="submit" className="h-8 px-3.5 text-[13px]" disabled={!dirty || saving}>{saving ? "저장 중…" : "저장하기"}</Button>
            {error && <p role="alert" className="w-full rounded-xl bg-ineligible-soft px-4 py-3 text-sm font-semibold text-ineligible">{error}</p>}
          </div>
        </form>
      </DetailCard>
    </DetailSection>
  );
}
