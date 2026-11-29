import { MessageCircleQuestion } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewResponse } from "@/api/client";
import { CRITERION_STYLES } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";

const PLAN_STYLES: Record<string, string> = {
  있음: "bg-eligible-soft text-eligible",
  약함: "bg-check-soft text-check",
  없음: "bg-ineligible-soft text-ineligible",
};
const CROSS_STYLES: Record<string, string> = {
  중복: "bg-check-soft text-check",
  불일치: "bg-ineligible-soft text-ineligible",
  빠짐: "bg-slate-100 text-ink-sub",
};

function unitLabel(unit: "chars" | "bytes" | null | undefined) {
  return unit === "bytes" ? "바이트" : "자";
}

function ResultBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3">
      <p className="text-[13px] font-bold text-ink-sub">{title}</p>
      {children}
    </div>
  );
}

/** 초안 점검 결과 (총평·분량 맞추기·구체화 질문·구성 점검·다른 문항 비교). 평가 요소별 결과는 문항 카드에 붙여 보여 준다. */
export function ReviewResult({ result, essayTitle, stale }: { result: ReviewResponse; essayTitle: (index: number) => string; stale: boolean }) {
  const count = result.count;
  const unit = unitLabel(count.limit_unit);
  const limitNote = count.limit_status === "over" ? " · 분량 넘침" : count.limit_status === "under" ? " · 분량 모자람" : count.limit_status === "ok" ? " · 분량 맞음" : "";
  const fix = result.length_fix;
  const trim = fix?.trim ?? [];
  const expand = fix?.expand ?? [];
  const vague = result.vague ?? [];
  const planCheck = result.plan_check ?? [];
  const crossCheck = result.cross_check ?? [];
  return (
    <div className="flex flex-col gap-3">
      {stale && (
        <p className="rounded-lg bg-check-soft px-3 py-2 text-xs font-semibold text-check">점검한 뒤 초안을 고쳤어요. 아래 결과는 고치기 전 초안 기준이에요.</p>
      )}
      <div className="flex flex-col gap-2 rounded-xl border border-brand-line bg-brand-soft/50 px-4 py-3">
        <p className="text-wrap-ko text-sm leading-6 text-ink"><span className="mr-1 font-bold">총평</span>{result.summary}</p>
        {result.question_fit && (
          <p className="text-wrap-ko text-[13px] leading-6 text-ink-sub">
            <span className={cn("mr-1.5 rounded-full px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[result.question_fit.status])}>문항 답변 {result.question_fit.status}</span>
            {result.question_fit.advice}
          </p>
        )}
        <p className={cn("text-xs tabular-nums text-ink-muted", count.limit_status && count.limit_status !== "ok" && "font-bold text-ineligible")}>
          공백 포함 {count.chars_with_spaces.toLocaleString()}자 · 공백 제외 {count.chars_without_spaces.toLocaleString()}자 · {count.bytes_cp949.toLocaleString()}바이트
          {count.limit ? ` (분량 ${count.limit}${count.limit_source === "직접 입력" ? ", 직접 입력" : ""})` : ""}{limitNote}
        </p>
      </div>

      {fix && (
        <ResultBlock title={fix.status === "over" ? `분량 맞추기: ${(fix.current - fix.target).toLocaleString()}${unit} 줄여야 해요` : `분량 맞추기: ${(fix.target - fix.current).toLocaleString()}${unit} 더 써야 해요`}>
          {fix.status === "over" && trim.length > 0 && (
            <>
              <ul className="flex flex-col gap-1.5">
                {trim.map((t, i) => (
                  <li key={i} className="text-wrap-ko text-[13px] leading-6">
                    <span className="text-ink-sub">“{t.sentence}”</span>
                    <span className="ml-1 tabular-nums text-xs text-ink-muted">({t.chars.toLocaleString()}{unit})</span>
                    {t.reason && <span className="block text-xs text-ink-muted">{t.reason}</span>}
                  </li>
                ))}
              </ul>
              {fix.after_trim != null && (
                <p className={cn("text-xs font-bold tabular-nums", fix.after_trim_status === "ok" ? "text-eligible" : "text-check")}>
                  이 문장들을 빼거나 줄이면 {fix.current.toLocaleString()} → {fix.after_trim.toLocaleString()}{unit}
                  {fix.after_trim_status === "ok" ? " (분량 맞음)" : " (아직 넘침, 더 줄여야 해요)"}
                </p>
              )}
            </>
          )}
          {fix.status === "under" && expand.map((e, i) => (
            <p key={i} className="text-wrap-ko text-[13px] leading-6 text-ink"><span className="mr-1 font-bold">{e.target}</span>{e.advice}</p>
          ))}
          <p className="text-xs text-ink-muted">글자 수는 프로그램이 정확히 센 값이에요. 어떤 문장을 고칠지는 직접 정해 주세요.</p>
        </ResultBlock>
      )}

      {vague.length > 0 && (
        <ResultBlock title="더 구체적으로 쓸 수 있는 문장">
          <ul className="flex flex-col gap-2">
            {vague.map((v, i) => (
              <li key={i} className="text-wrap-ko text-[13px] leading-6">
                <span className="text-ink-sub">“{v.sentence}”</span>
                <span className="mt-0.5 flex items-start gap-1 text-ink"><MessageCircleQuestion className="mt-1 h-3.5 w-3.5 shrink-0 text-brand" />{v.question}</span>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {planCheck.length > 0 && (
        <ResultBlock title="소재 찾기에서 만든 구성대로 썼는지">
          <ul className="flex flex-col gap-1.5">
            {planCheck.map((p, i) => (
              <li key={i} className="text-wrap-ko flex flex-wrap items-start gap-2 text-[13px] leading-6">
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", PLAN_STYLES[p.status])}>{p.status}</span>
                <span className="font-semibold text-ink">{p.step}</span>
                {p.advice && <span className="w-full text-ink-sub">{p.advice}</span>}
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {crossCheck.length > 0 && (
        <ResultBlock title="다른 문항과 함께 보면">
          <ul className="flex flex-col gap-1.5">
            {crossCheck.map((c, i) => (
              <li key={i} className="text-wrap-ko text-[13px] leading-6">
                <span className={cn("mr-1.5 rounded-full px-2 py-0.5 text-xs font-bold", CROSS_STYLES[c.type])}>{c.type}</span>
                <span className="text-xs text-ink-muted">{c.essays.map(essayTitle).join(" · ")}</span>
                <span className="block text-ink">{c.detail}</span>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}
    </div>
  );
}
