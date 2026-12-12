/**
 * 필수 서류를 다 체크한 순간 띄우는 완료 팝업. 저장하는 상태 없이 다음에 할 일만 알려 준다.
 * 문구·버튼은 completionGuide가 정하고, 여기서는 보여 주기와 버튼 동작만 맡는다.
 * 모양은 지원 준비 시작 팝업(StartApplicationDialog)과 같다.
 */
import { Check, Copy, ExternalLink, PenLine, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import type { CompletionGuide } from "./completion";

export function CompletionDialog({ guide, onWrite, onClose }: { guide: CompletionGuide; onWrite: (essay: number | null) => void; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const action = guide.action;

  useEffect(() => {
    dialogRef.current?.focus();
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="completion-dialog-title"
        aria-describedby="completion-dialog-desc"
        tabIndex={-1}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        <div className="flex items-start gap-3 border-b px-6 py-5">
          <h2 id="completion-dialog-title" className="min-w-0 flex-1 font-display text-base font-bold tracking-[-0.01em] text-ink">{guide.title}</h2>
          <button type="button" aria-label="닫기" onClick={onClose} className="-mr-2 -mt-1 grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-purple-50 hover:text-primary">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="px-6 py-5">
          <div id="completion-dialog-desc" className="text-wrap-ko space-y-1.5 rounded-xl bg-purple-50 px-3.5 py-3 text-sm leading-6 text-slate-700">
            {guide.lines.map((line) => <p key={line}>{line}</p>)}
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>닫기</Button>
            {action?.kind === "write" && (
              <Button type="button" onClick={() => onWrite(action.essay)}>
                <PenLine className="h-4 w-4" aria-hidden />{action.label}
              </Button>
            )}
            {action?.kind === "link" && (
              <Button asChild>
                <a href={action.href} target="_blank" rel="noopener noreferrer">
                  {action.label}<ExternalLink className="h-4 w-4" aria-hidden />
                </a>
              </Button>
            )}
            {action?.kind === "copy" && (
              <Button type="button" onClick={() => void copy(action.value)}>
                {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                {copied ? "복사했어요" : action.label}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
