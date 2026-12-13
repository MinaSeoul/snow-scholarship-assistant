import { Award, ChevronDown, ClipboardCheck, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { APPLICATION_STATUS_LABELS, useApplications } from "@/lib/applications";
import { cn } from "@/lib/utils";
import { StartApplicationDialog } from "./StartApplicationDialog";

/**
 * 지원 준비 시작 버튼 (상세 화면·지원 준비 화면 상단).
 * 관심 공고(책갈피)와 달리 "지원하기로 했다"는 결정이라 글자가 있는 채워진 버튼으로 둔다.
 * 누른 뒤에는 상태 칩(지원 준비 중 ▾)으로 바뀌고, 메뉴에서 나의 장학금으로 가거나 지원을 취소한다.
 */
export function ApplyButton({ scholarshipId, scholarshipName = "", className, statusOnly = false, size = "compact" }: { scholarshipId: string; /** 시작 확인 팝업에 보여 줄 공고명 */ scholarshipName?: string; className?: string; size?: "compact" | "large"; /** 지원하지 않은 공고면 아무것도 보여 주지 않는다 (상세 요약처럼 시작 버튼이 따로 있을 때) */ statusOnly?: boolean }) {
  const { studentId } = useStudent();
  const navigate = useNavigate();
  const { applicationOf, cancel, isBusy, loading } = useApplications(studentId);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const application = applicationOf(scholarshipId);
  const busy = isBusy(scholarshipId);
  const sizing = size === "large" ? "h-12 gap-2 rounded-xl px-4 text-sm" : "h-9 gap-1.5 rounded-lg px-3 text-xs";
  const iconSizing = size === "large" ? "h-4 w-4" : "h-5 w-5";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!studentId || (loading && !application)) return null;

  if (!application?.status) {
    if (statusOnly) return null;
    return (
      <>
        <Button size="sm" className={cn(sizing, "bg-purple-100 text-primary hover:bg-purple-200", className)} disabled={busy} onClick={() => setConfirming(true)}>
          <ClipboardCheck className={cn("shrink-0", iconSizing)} aria-hidden />
          {busy ? "시작하는 중" : "지원 준비 시작"}
        </Button>
        {confirming && (
          <StartApplicationDialog
            scholarshipId={scholarshipId}
            scholarshipName={scholarshipName}
            onStarted={() => setConfirming(false)}
            onClose={() => setConfirming(false)}
          />
        )}
      </>
    );
  }

  const status = application.status;
  const Icon = status === "awarded" ? Award : status === "not_awarded" ? XCircle : null;
  const tone =
    status === "awarded"
      ? "border-eligible-line bg-eligible-soft text-eligible"
      : status === "not_awarded"
        ? "border-slate-200 bg-slate-50 text-slate-600"
        : "border-eligible-line bg-eligible-soft text-eligible";

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("inline-flex items-center whitespace-nowrap border font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand", sizing, tone)}
      >
        {Icon && <Icon className={cn("shrink-0", iconSizing)} aria-hidden />}
        {APPLICATION_STATUS_LABELS[status]}
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border bg-white py-1 text-sm shadow-lg">
          <button type="button" role="menuitem" className="block w-full px-3.5 py-2 text-left hover:bg-slate-50" onClick={() => navigate("/my")}>
            나의 장학금에서 보기
          </button>
          {status === "applying" && (
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3.5 py-2 text-left text-ineligible hover:bg-ineligible-soft"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                const back = application.from_scrap ? " 관심 공고로 돌아가요." : "";
                if (window.confirm(`지원 준비를 취소할까요?${back}`)) void cancel(scholarshipId);
              }}
            >
              지원 취소
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 장학금 상세 요약의 큰 「지원 준비」 버튼. 지원하지 않은 공고면 확인 팝업을 띄우고, 시작에 성공하면 나의 장학금으로 간다.
 * 이미 지원 중이면 팝업 없이 지원 준비 화면으로 간다.
 */
export function PrepareButton({ scholarshipId, scholarshipName, onPrepare, className }: { scholarshipId: string; scholarshipName: string; onPrepare: () => void; className?: string }) {
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const { applicationOf, isBusy } = useApplications(studentId);
  const [confirming, setConfirming] = useState(false);
  const status = applicationOf(scholarshipId)?.status ?? null;
  const busy = isBusy(scholarshipId);
  const label = status === "applying" ? "지원 준비 이어 하기" : status ? "지원 준비 화면 보기" : busy ? "시작하는 중" : "지원 준비 시작";
  return (
    <>
      <Button size="lg" variant="outline" className={className} disabled={busy} onClick={() => (status ? onPrepare() : setConfirming(true))}>
        {label}
      </Button>
      {confirming && (
        <StartApplicationDialog
          scholarshipId={scholarshipId}
          scholarshipName={scholarshipName}
          onStarted={() => {
            setConfirming(false);
            navigate("/my");
          }}
          confirmLabel="시작하고 나의 장학금 보기"
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  );
}
