import { Compass } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "@/api/client";
import { cn } from "@/lib/utils";

// 공고 상담(pages/Chat)과 목록 상담 패널(ChatLauncher)이 함께 쓰는 대화 부품

export const QUESTION_MAX = 1000; // 서버 ChatInput.question 최대 길이
export const HISTORY_MAX = 40; // 서버가 받는 history 최대 개수
export const TURN_MAX = 4000; // history 항목 하나의 최대 길이

/** 오류 종류별 화면 처리 (docs/api.md /chat/counsel 오류 표) */
export type ChatError =
  | { kind: "retry"; question: string; message: string; retryAfter?: number } // 502·504·429·연결 실패 등
  | { kind: "fallback"; message: string } // 503: AI 대신 조건별 설명
  | { kind: "notice"; message: string }; // 400·422: 질문을 바꿔 다시 입력

export function toChatError(error: unknown, question: string): ChatError {
  if (!(error instanceof ApiError)) return { kind: "retry", question, message: "답변을 받지 못했어요. 잠시 후 다시 시도해 주세요." };
  if (error.status === 422) return { kind: "notice", message: "질문을 입력해 주세요." };
  if (error.status === 400) return { kind: "notice", message: error.message };
  if (error.status === 503) return { kind: "fallback", message: error.message };
  return { kind: "retry", question, message: error.message, retryAfter: error.status === 429 ? error.retryAfter : undefined };
}

export function BotAvatar({ size = "sm" }: { size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center bg-brand-deep text-purple-200",
        size === "md" ? "h-[34px] w-[34px] rounded-[10px]" : "h-[30px] w-[30px] rounded-full",
      )}
    >
      <Compass className={size === "md" ? "h-5 w-5" : "h-4 w-4"} strokeWidth={size === "md" ? 1.8 : 2} />
    </span>
  );
}

export function BotBubble({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className={cn("flex items-start gap-2.5", wide ? "max-w-[94%]" : "max-w-[86%]")}>
      <BotAvatar />
      <div className={cn("text-wrap-ko min-w-0 rounded-[4px_16px_16px_16px] border border-line bg-white px-4 py-3 text-sm leading-6 text-ink", className)}>
        {children}
      </div>
    </div>
  );
}

export function UserBubble({ children }: { children: ReactNode }) {
  return (
    <div className="flex justify-end">
      <div className="text-wrap-ko max-w-[80%] whitespace-pre-wrap rounded-[16px_4px_16px_16px] bg-purple-100 px-4 py-3 text-sm leading-6 text-ink">{children}</div>
    </div>
  );
}

/** 429에서 Retry-After 초만큼 다시 시도 버튼을 막아 둠 */
export function useCountdown(seconds?: number) {
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    setLeft(seconds ?? 0);
    if (!seconds) return;
    const timer = window.setInterval(() => setLeft((s) => (s <= 1 ? (window.clearInterval(timer), 0) : s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);
  return left;
}
