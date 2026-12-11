import { SectionTitle } from "@/components/common/SectionTitle";
import { useContext, useState, type FormEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ApiError } from "@/api/client";
import { CollapsibleRow } from "@/components/common/DetailParts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ProfileEditContext, SectionDraftContext } from "./ProfileEditContext";
import { sameValue, toDraft, toValues, type SsaDraft, type SsaFieldName } from "./ssaFields";

export type ProfileSectionVariant = "full" | "compact";

export interface ProfileSectionToggle {
  isOpen: (title: string) => boolean;
  onToggle: (title: string) => void;
}

interface ProfileSectionProps {
  title: string;
  icon: LucideIcon;
  variant: ProfileSectionVariant;
  toggle?: ProfileSectionToggle;
  editable?: SsaFieldName[];
  children: ReactNode;
}

function EditableBody({ names, children }: { names: SsaFieldName[]; children: ReactNode }) {
  const edit = useContext(ProfileEditContext);
  const [draft, setDraft] = useState<SsaDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const grid = <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{children}</dl>;

  if (!edit || names.length === 0) return grid;
  if (!draft) {
    return (
      <>
        {grid}
        <div className="mt-4 flex justify-end">
          <Button type="button" className="h-8 px-3.5 text-[13px]" variant="outline" onClick={() => setDraft(toDraft(edit.student))}>수정</Button>
        </div>
      </>
    );
  }

  const before = toValues(toDraft(edit.student));
  const after = toValues(draft);
  const changes = Object.fromEntries(names.filter((name) => !sameValue(before[name], after[name])).map((name) => [name, after[name]]));
  const dirty = Object.keys(changes).length > 0;
  const close = () => {
    setDraft(null);
    setError(null);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await edit.save(changes);
      close();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionDraftContext.Provider value={{ draft, set: (key, value) => setDraft((d) => (d ? { ...d, [key]: value } : d)) }}>
      <form onSubmit={submit}>
        {grid}
        {error && <p role="alert" className="mt-3 text-xs font-semibold text-ineligible">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" className="h-8 px-3.5 text-[13px]" variant="outline" disabled={saving} onClick={close}>취소</Button>
          <Button type="submit" className="h-8 px-3.5 text-[13px]" disabled={!dirty || saving}>{saving ? "저장 중…" : "저장"}</Button>
        </div>
      </form>
    </SectionDraftContext.Provider>
  );
}

export function ProfileSection({ title, icon: Icon, variant, toggle, editable = [], children }: ProfileSectionProps) {
  if (toggle) {
    return (
      <CollapsibleRow title={<><Icon className="h-4 w-4 shrink-0 text-primary" />{title}</>} open={toggle.isOpen(title)} onToggle={() => toggle.onToggle(title)}>
        <EditableBody names={editable}>{children}</EditableBody>
      </CollapsibleRow>
    );
  }
  return (
    <section className="surface overflow-hidden">
      <div className={cn("flex items-center gap-3 border-b bg-slate-50/70", variant === "compact" ? "px-4 py-3" : "px-5 py-4")}>
        <Icon className="h-4 w-4 text-primary" />
        <SectionTitle>{title}</SectionTitle>
      </div>
      <dl className={cn("grid", variant === "compact" ? "grid-cols-2 gap-x-4 gap-y-4 p-4" : "gap-x-6 gap-y-5 p-5 sm:grid-cols-2 lg:grid-cols-3")}>
        {children}
      </dl>
    </section>
  );
}
