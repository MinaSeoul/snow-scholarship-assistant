/**
 * 수혜 결과 입력 팝업: 받았어요 / 선발되지 않았어요 중 하나를 고르고, 받았으면 금액(선택)을 적는다.
 * 수혜 확정은 장학팀 수혜 학생 명단(CSV: 이름·학번·금액)에 들어간다. 이미 입력한 결과도 여기서 고치거나 되돌린다.
 */
import { Award, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ApplicationStatus } from "@/api/client";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { useApplications } from "@/lib/applications";
import { cn } from "@/lib/utils";

type Result = Exclude<ApplicationStatus, "applying">;

interface AwardResultDialogProps {
  scholarshipId: string;
  scholarshipName: string;
  /** 이미 입력한 결과 (고칠 때) */
  current?: { status: ApplicationStatus; amount: number | null };
  onClose: () => void;
}

const digits = (text: string) => text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
const withCommas = (text: string) => (text ? Number(text).toLocaleString("ko-KR") : "");

export function AwardResultDialog({ scholarshipId, scholarshipName, current, onClose }: AwardResultDialogProps) {
  const { studentId } = useStudent();
  const { update, isBusy, actionError } = useApplications(studentId);
  const [tried, setTried] = useState(false);
  const answered = current && current.status !== "applying" ? (current.status as Result) : null;
  const [result, setResult] = useState<Result | null>(answered);
  const [amount, setAmount] = useState(current?.amount != null ? String(current.amount) : "");
  const dialogRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const busy = isBusy(scholarshipId);

  useEffect(() => {
    dialogRef.current?.focus();
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // 팝업 뒤 화면이 스크롤되지 않게
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  useEffect(() => {
    if (result === "awarded") amountRef.current?.focus();
  }, [result]);

  const save = async () => {
    if (!result) return;
    setTried(true);
    const ok = await update(scholarshipId, { status: result, amount: result === "awarded" && amount ? Number(amount) : null });
    if (ok) onClose();
  };

  const undo = async () => {
    setTried(true);
    if (await update(scholarshipId, { status: "applying" })) onClose();
  };

  const option = (value: Result, Icon: typeof Award, title: string, note: string) => {
    const selected = result === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setResult(value)}
        className={cn(
          "flex flex-1 flex-col items-center gap-1.5 rounded-xl border px-3 py-4 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300",
          selected ? "border-primary bg-purple-50 text-primary" : "border-purple-200 bg-white text-slate-600 hover:bg-purple-50",
        )}
      >
        <Icon className={cn("h-6 w-6", selected ? "text-primary" : "text-slate-400")} aria-hidden />
        <span className="text-[15px] font-bold">{title}</span>
        <span className="text-xs text-slate-500">{note}</span>
      </button>
    );
  };

  // body로 portal: sticky 요약 칸처럼 stacking context를 만드는 부모 안에서 열려도 본문 위에 뜬다
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="presentation" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="award-dialog-title"
        tabIndex={-1}
        onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        <div className="flex items-start gap-3 border-b px-6 py-5">
          <div className="min-w-0 flex-1">
            <h2 id="award-dialog-title" className="font-display text-base font-bold tracking-[-0.01em] text-ink">수혜 결과 입력</h2>
            <p className="text-wrap-ko mt-1 text-sm text-slate-500">{scholarshipName}</p>
          </div>
          <button type="button" aria-label="닫기" onClick={onClose} disabled={busy} className="-mr-2 -mt-1 grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-purple-50 hover:text-primary">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <form
          className="px-6 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div role="radiogroup" aria-label="수혜 결과" className="flex gap-2.5">
            {option("awarded", Award, "받았어요", "선발되어 장학금을 받아요")}
            {option("not_awarded", XCircle, "선발되지 않았어요", "이번에는 받지 못했어요")}
          </div>

          {result === "awarded" && (
            <div className="mt-5">
              <label htmlFor="award-amount" className="text-sm font-bold text-slate-700">
                받은 금액 <span className="font-medium text-slate-400">(선택)</span>
              </label>
              <div className="mt-1.5 flex h-11 items-center rounded-xl border border-purple-200 bg-white px-3.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-purple-100">
                <input
                  ref={amountRef}
                  id="award-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  value={withCommas(amount)}
                  onChange={(e) => setAmount(digits(e.target.value).slice(0, 10))}
                  placeholder="1,500,000"
                  className="min-w-0 flex-1 bg-transparent text-right text-[15px] font-semibold tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-slate-300"
                />
                <span className="ml-1.5 text-sm font-semibold text-slate-500">원</span>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">모르면 비워 두셔도 돼요.</p>
            </div>
          )}

          <p className="text-wrap-ko mt-5 rounded-xl bg-purple-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600">
            수혜 확정은 장학팀의 수혜 학생 명단에 이름·학번·금액으로 들어가요.
          </p>

          {tried && actionError && (
            <p role="alert" className="mt-3 text-sm font-semibold text-ineligible">{actionError}</p>
          )}

          <div className="mt-5 flex items-center gap-2">
            {answered && (
              <button type="button" onClick={() => void undo()} disabled={busy} className="text-xs font-semibold text-slate-500 hover:text-primary hover:underline">
                지원 준비 중으로 되돌리기
              </button>
            )}
            <span className="ml-auto flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>취소</Button>
              <Button type="submit" disabled={!result || busy}>{busy ? "저장하는 중" : "저장"}</Button>
            </span>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
