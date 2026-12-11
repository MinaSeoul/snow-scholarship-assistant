import { MessageCircleQuestion, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 소재 찾기를 열기 전에 무엇을 하는 기능인지 알려 주는 한 줄 카드. 눌러서 떠 있는 대화 창을 연다. */
export function CoachLauncher({ whole, chatting, onOpen }: { whole: boolean; chatting: boolean; onOpen: () => void }) {
  return (
    <section
      aria-label={whole ? "지원서 전체 소재 찾기" : "대화로 소재 찾기"}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-white px-4 py-3"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><MessageCircleQuestion className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-extrabold text-ink">{whole ? "지원서 전체 소재 찾기" : "대화로 소재 찾기"}</p>
        <p className="text-wrap-ko text-xs leading-5 text-ink-sub">
          {whole
            ? "질문에 답하면 쓸 경험을 모아 문항마다 나눠 줘요. 글은 대신 써 주지 않아요."
            : "질문에 답하며 이 문항에 쓸 경험을 고르고 글의 구성까지 정리해요. 글은 대신 써 주지 않아요."}
        </p>
      </div>
      <Button variant="outline" size="sm" onClick={onOpen}>{chatting ? "대화 이어 보기" : "대화 시작하기"}</Button>
    </section>
  );
}

/**
 * 화면을 막지 않고 오른쪽 아래에 떠 있는 소재 찾기 대화 창. 열어 둔 채로 편집기와 초안 받기를 계속 쓸 수 있다.
 * 닫아도 안의 대화는 지워지지 않는다(창만 숨긴다). 좁은 화면에서는 전체 폭으로 열린다.
 */
export function CoachWindow({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <section
      role="dialog"
      aria-label={title}
      aria-hidden={!open}
      className={cn(
        "fixed z-50 flex-col overflow-hidden border border-line bg-white shadow-2xl shadow-purple-900/15",
        "inset-0 sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(40rem,calc(100vh-3rem))] sm:w-[28rem] sm:rounded-[18px]",
        open ? "flex" : "hidden",
      )}
    >
      <header className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><MessageCircleQuestion className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">{title}</span>
        <button type="button" onClick={onClose} aria-label="소재 찾기 창 닫기" className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-ink-sub hover:bg-purple-50">
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto bg-sunken p-3">{children}</div>
    </section>
  );
}
