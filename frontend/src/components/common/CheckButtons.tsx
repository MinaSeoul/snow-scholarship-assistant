import { cn } from "@/lib/utils";

/**
 * 직접 확인 조건을 학생이 원문을 보고 확인하는 버튼 (PUT /judge/checks, 서버 판정에 반영).
 * 장학금 상세 「자격 조건」과 목록 상담 패널이 같이 쓴다.
 * - 필수 조건: [충족해요] [충족하지 않아요] / 제외 조건: [해당하지 않아요] [해당해요]
 * - met = 필수 충족 · 제외 대상 아님, unmet = 필수 충족 못 함 · 제외 대상
 */
export type CheckValue = "met" | "unmet";
type Kind = "required" | "exclude" | "preferred";

const LABELS: Record<"required" | "exclude", Record<CheckValue, { button: string; done: string }>> = {
  required: {
    met: { button: "충족해요", done: "충족한다고 확인했어요" },
    unmet: { button: "충족하지 않아요", done: "충족하지 않는다고 확인했어요" },
  },
  exclude: {
    met: { button: "해당하지 않아요", done: "제외 대상이 아니라고 확인했어요" },
    unmet: { button: "해당해요", done: "제외 대상에 해당한다고 확인했어요" },
  },
};

export function checkDoneText(kind: Kind, value: CheckValue): string {
  return LABELS[kind === "exclude" ? "exclude" : "required"][value].done;
}

export function CheckButtons({ kind, value, busy, onChoose, className }: {
  kind: Kind;
  /** 이미 확인한 값. null이면 아직 확인 전 */
  value: CheckValue | null;
  busy?: boolean;
  onChoose: (value: CheckValue | null) => void;
  className?: string;
}) {
  const labels = LABELS[kind === "exclude" ? "exclude" : "required"];
  if (value) {
    return (
      <div className={cn("flex flex-wrap items-center gap-2 text-sm", className)}>
        <span className={cn("font-bold", value === "met" ? "text-primary" : "text-ineligible")}>{labels[value].done}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => onChoose(null)}
          className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline disabled:opacity-50"
        >
          되돌리기
        </button>
      </div>
    );
  }
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {(["met", "unmet"] as const).map((v) => (
        <button
          key={v}
          type="button"
          disabled={busy}
          onClick={() => onChoose(v)}
          className={cn(
            "rounded-lg border px-3 py-1.5 text-sm font-bold transition disabled:opacity-50",
            v === "met"
              ? "border-brand bg-brand text-white hover:bg-brand-deep"
              : "border-slate-300 bg-white text-slate-700 hover:bg-purple-100",
          )}
        >
          {labels[v].button}
        </button>
      ))}
    </div>
  );
}
