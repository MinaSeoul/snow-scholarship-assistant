import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ChatFab } from "@/components/chat/ChatFab";
import { BotAvatar } from "@/components/chat/ChatParts";
import { cn } from "@/lib/utils";

/** 오른쪽 아래에 떠 있는 버튼(「내 맞춤 장학금」 상담 버튼과 같은 자리). 글자를 같이 둬서 무엇을 하는 대화인지 누르기 전에 알 수 있다. */
export function CoachLauncher({ whole, chatting, open, onOpen }: { whole: boolean; chatting: boolean; open: boolean; onOpen: () => void }) {
  const title = whole ? "AI와 지원서 소재 찾기" : "AI와 대화로 소재 찾기";
  const hint = whole ? "경험을 문항마다 나눠 줘요" : "쓸 경험을 고르고 구성을 정리해요";
  return <ChatFab title={title} hint={hint} chatting={chatting} open={open} onOpen={onOpen} note="글은 대신 써 주지 않아요" />;
}

/**
 * 화면을 막지 않고 오른쪽 아래에 떠 있는 소재 찾기 대화 창. 열어 둔 채로 편집기와 초안 받기를 계속 쓸 수 있다.
 * 닫아도 안의 대화는 지워지지 않는다(창만 숨긴다). 좁은 화면에서는 전체 폭으로 열린다.
 */
export function CoachWindow({ open, onClose, title, subtitle, onReset, canReset, children, footer }: { open: boolean; onClose: () => void; title: string; subtitle: string; onReset: () => void; canReset: boolean; children: ReactNode; footer?: ReactNode }) {
  const [confirming, setConfirming] = useState(false);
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
        <BotAvatar size="md" />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="text-[15px] font-bold text-ink">{title}</span>
          <span className="truncate text-xs text-ink-muted">{subtitle}</span>
        </div>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={!canReset}
          className="ml-auto min-h-9 shrink-0 whitespace-nowrap rounded-[10px] border border-line bg-white px-3 text-xs font-medium text-ink-sub hover:bg-purple-50 disabled:opacity-50"
        >
          새 대화
        </button>
        <button type="button" onClick={() => { setConfirming(false); onClose(); }} aria-label="소재 찾기 창 닫기" className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-ink-sub hover:bg-purple-50">
          <X className="h-4 w-4" />
        </button>
      </header>
      {/* 한 번 누르면 바로 지우지 않고, 창 안에서 다시 확인한 뒤에만 지운다 */}
      {confirming && (
        <div role="alertdialog" aria-label="새 대화 확인" className="flex flex-wrap items-center gap-2 border-b border-ineligible-line bg-ineligible-soft px-4 py-2.5">
          <span className="min-w-0 flex-1 text-xs font-bold text-ineligible">지금까지 나눈 대화가 모두 지워져요. 새로 시작할까요?</span>
          <Button size="sm" className="bg-ineligible-solid text-white hover:bg-ineligible" onClick={() => { setConfirming(false); onReset(); }}>새로 시작</Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>취소</Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col bg-sunken">{children}</div>
      {footer && <div className="shrink-0 border-t border-slate-100 bg-white px-3 py-2">{footer}</div>}
    </section>
  );
}
