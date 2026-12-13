/**
 * 지원 준비 시작 확인 팝업: 누르기 전에 무엇이 바뀌는지(나의 장학금 추가, 관심 공고에서 옮김, 수혜 여부 알림) 알려 준다.
 * 시작하는 동안 버튼을 막고, 성공하면 onStarted를 호출하고, 실패하면 팝업 안에 문구를 보여 준다.
 * 모양은 수혜 결과 입력 팝업(AwardResultDialog)과 같다.
 */
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { useApplications } from "@/lib/applications";

interface StartApplicationDialogProps {
  scholarshipId: string;
  scholarshipName: string;
  onStarted: () => void;
  onClose: () => void;
  confirmLabel?: string;
}

export function StartApplicationDialog({ scholarshipId, scholarshipName, onStarted, onClose, confirmLabel = "시작하고 준비하기" }: StartApplicationDialogProps) {
  const { studentId } = useStudent();
  const { start, isBusy, actionError } = useApplications(studentId);
  const [tried, setTried] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const busy = isBusy(scholarshipId);

  useEffect(() => {
    dialogRef.current?.focus();
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // 팝업 뒤 화면이 스크롤되지 않게
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  const confirm = async () => {
    setTried(true);
    if (await start(scholarshipId)) onStarted();
  };

  // body로 portal: sticky 요약 칸처럼 stacking context를 만드는 부모 안에서 열려도 본문 위에 뜬다
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="presentation" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="start-dialog-title"
        aria-describedby="start-dialog-desc"
        tabIndex={-1}
        onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        <div className="flex items-start gap-3 border-b px-6 py-5">
          <div className="min-w-0 flex-1">
            <h2 id="start-dialog-title" className="font-display text-base font-bold tracking-[-0.01em] text-ink">지원 준비를 시작할까요?</h2>
            <p className="text-wrap-ko mt-1 text-sm text-slate-500">{scholarshipName}</p>
          </div>
          <button type="button" aria-label="닫기" onClick={onClose} disabled={busy} className="-mr-2 -mt-1 grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-purple-50 hover:text-primary">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="px-6 py-5">
          <p id="start-dialog-desc" className="text-wrap-ko rounded-xl bg-purple-50 px-3.5 py-3 text-sm leading-6 text-slate-700">
            나의 장학금에 추가되고, 관심 공고에 있던 공고는 나의 장학금으로 옮겨져요. 결과가 나올 즈음 수혜 여부를 알림으로 물어봐요.
          </p>

          {tried && actionError && (
            <p role="alert" className="mt-3 text-sm font-semibold text-ineligible">{actionError}</p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>취소</Button>
            <Button type="button" onClick={() => void confirm()} disabled={busy}>{busy ? "시작하는 중" : confirmLabel}</Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
