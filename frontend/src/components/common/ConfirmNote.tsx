import { useState, type ReactNode } from "react";
import { Info, type LucideIcon } from "lucide-react";

function readConfirmed(storageKey: string): boolean {
  try {
    return localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

export function ConfirmNote({ storageKey, label, icon: Icon = Info, children }: {
  storageKey: string;
  label: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  const [confirmed, setConfirmed] = useState(() => readConfirmed(storageKey));
  if (confirmed) return null;

  function confirm() {
    setConfirmed(true);
    try {
      localStorage.setItem(storageKey, "1");
    } catch {
      return;
    }
  }

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-purple-200 py-2 pl-4 pr-2 text-xs leading-5 text-slate-500">
      <p className="text-wrap-ko flex min-w-0 flex-1 items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{children}</span>
      </p>
      <button
        type="button"
        onClick={confirm}
        aria-label={`${label} 확인`}
        className="h-8 shrink-0 rounded-lg px-3 text-xs font-bold text-primary transition-colors hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300"
      >
        확인
      </button>
    </div>
  );
}
