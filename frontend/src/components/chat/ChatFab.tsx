import { BotMessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 오른쪽 아래에 떠 있는 AI 챗봇 버튼 (지원서 소재 찾기·맞춤 목록·캘린더가 같이 쓴다).
 * 제목과 한 줄 설명을 같이 둬서 무엇을 하는 대화인지 누르기 전에 알 수 있다. 창이 열려 있으면 숨긴다.
 */
export function ChatFab({ title, hint, chatting, open, onOpen, note }: {
  title: string;
  hint: string;
  /** 대화가 있으면 제목 뒤에 「· 대화 중」 */
  chatting: boolean;
  open: boolean;
  onOpen: () => void;
  /** 마우스를 올리면 보이는 덧붙임 말. aria-label 끝에도 붙는다 */
  note?: string;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${title} 열기. ${hint}.${note ? ` ${note}.` : ""}`}
      title={note}
      className={cn(
        "fixed bottom-6 right-6 z-40 flex items-center gap-3 rounded-full bg-brand py-2.5 pl-3.5 pr-5 text-left text-white shadow-lg shadow-purple-900/25 transition hover:bg-brand-deep",
        open && "hidden",
      )}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/20"><BotMessageSquare className="h-5 w-5" /></span>
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-extrabold">{title}{chatting ? " · 대화 중" : ""}</span>
        <span className="text-xs text-white/80">{hint}</span>
      </span>
    </button>
  );
}
