import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** 지원 목록의 「지원 목록 복사」와 같은 글자 버튼(테두리·배경 없이 아이콘+글자). 복사·펼치기·삭제를 이 모양으로 통일한다. */
export function ToolbarButton({ tone = "default", className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "default" | "done" | "danger" }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-300 disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:h-4 [&_svg]:w-4",
        tone === "done" ? "text-eligible" : tone === "danger" ? "text-ineligible hover:text-ineligible-solid" : "text-slate-600 hover:text-primary",
        className,
      )}
      {...props}
    />
  );
}

export const ToolbarDivider = () => <span aria-hidden className="h-4 w-px bg-line" />;
