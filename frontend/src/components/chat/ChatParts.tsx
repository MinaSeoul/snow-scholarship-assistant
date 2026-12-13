import { BotMessageSquare } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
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

/** md: 대화창 머리의 SNOW 로고(글자 없는 눈꽃 아이콘), sm: 대화 속 챗봇 프로필(알약 버튼 ChatFab과 같은 봇 아이콘) */
export function BotAvatar({ size = "sm" }: { size?: "sm" | "md" }) {
  if (size === "md") {
    return (
      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] border border-line bg-white">
        <img src="/brand/snow-icon-color.svg" alt="" className="h-6 w-6 object-contain" />
      </span>
    );
  }
  return (
    <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-brand text-white">
      <BotMessageSquare className="h-4 w-4" />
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

// 챗봇 답에 허용하는 마크다운: 굵게, 목록, 문단(빈 줄), 줄바꿈, 주소 링크. 프롬프트(studio/counsel·feedback)와 같은 범위
const ALLOWED = ["p", "br", "strong", "em", "ul", "ol", "li", "a", "h1", "h2", "h3", "h4", "h5", "h6"];
const heading: Components["p"] = ({ children }) => <p className="font-semibold">{children}</p>;
const MD: Components = {
  p: ({ children }) => <p>{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5 marker:text-slate-400">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5 marker:text-slate-500">{children}</ol>,
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  // 공고 원문·발급처 주소 (상담 챗봇이 맥락에 받은 주소를 그대로 씀). http(s)만, 새 탭
  a: ({ href, children }) =>
    href && /^https?:\/\//.test(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-brand underline underline-offset-2">
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  // 제목·링크·코드·표는 쓰지 않게 했지만, 와도 일반 글로 보이게 한다
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
};

// 맨 주소(https://…)를 마크다운 자동 링크(<https://…>)로 바꾼다. remark-gfm 없이 링크로 그리려고.
// 주소에 쓰는 ASCII 문자까지만(뒤에 붙은 한글 조사·**·문장 부호는 빼고), 이미 <…>·(…) 안에 있는 주소는 건드리지 않는다
const BARE_URL = /(?<![<(])https?:\/\/[A-Za-z0-9\-._~:/?#@!$&+,;=%]*[A-Za-z0-9\-_~/#=&%]/g;
export function linkifyUrls(text: string): string {
  return text.replace(BARE_URL, (url) => `<${url}>`);
}

/** 챗봇 답 본문. 마크다운 원문을 받아 허용한 문법만 그린다(HTML은 그리지 않음) */
export function BotMarkdown({ children }: { children: string }) {
  return (
    <div className="space-y-3">
      <Markdown remarkPlugins={[remarkBreaks]} allowedElements={ALLOWED} unwrapDisallowed components={MD}>
        {linkifyUrls(children)}
      </Markdown>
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
