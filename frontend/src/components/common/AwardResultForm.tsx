import { Award } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { useApplications } from "@/lib/applications";
import { cn } from "@/lib/utils";

/**
 * 수혜 여부 입력: "받았어요"를 누르면 금액(선택)을 적고 저장한다. 수혜 확정은 장학팀 수혜 학생 명단(CSV)에 들어간다.
 */
export function AwardResultForm({ scholarshipId, compact = false, onDone }: { scholarshipId: string; compact?: boolean; onDone?: () => void }) {
  const { studentId } = useStudent();
  const { update, isBusy } = useApplications(studentId);
  const [mode, setMode] = useState<"ask" | "amount">("ask");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = isBusy(scholarshipId);

  const save = async (status: "awarded" | "not_awarded") => {
    let value: number | null = null;
    if (status === "awarded" && amount.trim()) {
      value = Number(amount.replace(/[,\s원]/g, ""));
      if (!Number.isInteger(value) || value < 0) {
        setError("금액은 숫자로 적어 주세요. 모르면 비워 두셔도 돼요.");
        return;
      }
    }
    setError(null);
    if (await update(scholarshipId, { status, amount: value })) onDone?.();
  };

  if (mode === "amount") {
    return (
      <form
        className={cn("flex flex-wrap items-end gap-2", compact && "text-xs")}
        onSubmit={(e) => {
          e.preventDefault();
          void save("awarded");
        }}
      >
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">
          받은 금액 (선택)
          <span className="flex items-center gap-1.5">
            <input
              inputMode="numeric"
              autoFocus
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setError(null);
              }}
              placeholder="1,500,000"
              aria-invalid={Boolean(error)}
              className="h-8 w-36 rounded-lg border border-slate-200 px-2.5 text-sm font-normal text-slate-900 focus:border-brand focus:outline-none"
            />
            <span className="text-sm font-normal text-slate-500">원</span>
          </span>
        </label>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "저장하는 중" : "수혜 확정 저장"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setMode("ask")}>
          돌아가기
        </Button>
        {error && <p role="alert" className="basis-full text-xs text-ineligible">{error}</p>}
        <p className="basis-full text-[11px] text-slate-500">수혜 확정은 장학팀 수혜 학생 명단에 들어가요.</p>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" disabled={busy} onClick={() => setMode("amount")}>
        <Award className="h-4 w-4" aria-hidden />
        받았어요
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save("not_awarded")}>
        선발되지 않았어요
      </Button>
    </div>
  );
}
