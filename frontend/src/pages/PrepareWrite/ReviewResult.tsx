import { MessageCircleQuestion } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewResponse } from "@/api/client";
import { ITEM_TEXT } from "@/components/common/DetailParts";
import { CRITERION_STYLES } from "@/pages/Prepare/writing";
import { cn } from "@/lib/utils";

const PLAN_STYLES: Record<string, string> = {
  있음: "border border-eligible-line bg-eligible-soft text-eligible",
  약함: "border border-brand-line bg-purple-50 text-primary",
  없음: "border border-ineligible-line bg-ineligible-soft text-ineligible",
};
const CROSS_STYLES: Record<string, string> = {
  중복: "border border-brand-line bg-purple-50 text-primary",
  불일치: "border border-ineligible-line bg-ineligible-soft text-ineligible",
  빠짐: "border border-slate-200 bg-slate-100 text-ink-sub",
};

function unitLabel(unit: "chars" | "bytes" | null | undefined) {
  return unit === "bytes" ? "바이트" : "자";
}

/** 점검 결과 한 덩어리: 공고 상세의 항목처럼 제목은 굵게, 설명은 한 단계 큰 글씨, 덩어리 사이는 옅은 구분선 */
function ResultBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <h4 className="text-[15px] font-bold text-slate-900">{title}</h4>
      {children}
    </section>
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
    <div className="flex flex-col divide-y divide-slate-100">
      {stale && (
        <p className="pb-4 text-sm font-semibold text-primary">점검한 뒤 초안을 고쳤어요. 아래 결과는 고치기 전 초안 기준이에요.</p>
      )}
      <ResultBlock title="총평">
        <p className={cn(ITEM_TEXT, "text-[15px] leading-7 text-ink")}>{result.summary}</p>
        {result.question_fit && (
          <p className={ITEM_TEXT}>
            <span className={cn("mr-1.5 rounded-lg px-2 py-0.5 text-xs font-bold", CRITERION_STYLES[result.question_fit.status])}>문항 답변 {result.question_fit.status}</span>
            {result.question_fit.advice}
          </p>
        )}
        <p
          className={cn("text-sm font-medium tabular-nums text-slate-500", count.limit_status && count.limit_status !== "ok" && "font-bold text-ineligible")}
          title={`공백 포함 기준 · 공백 제외 ${count.chars_without_spaces.toLocaleString()}자`}
        >
          내 초안 {count.chars_with_spaces.toLocaleString()}자
          {count.limit ? ` · 분량 ${count.limit}` : ""}{limitNote}
        </p>
      </ResultBlock>

      {fix && (
        <ResultBlock title={fix.status === "over" ? `분량 맞추기: ${(fix.current - fix.target).toLocaleString()}${unit} 줄여야 해요` : `분량 맞추기: ${(fix.target - fix.current).toLocaleString()}${unit} 더 써야 해요`}>
          {fix.status === "over" && trim.length > 0 && (
            <>
              <ul className="flex flex-col gap-2">
                {trim.map((t, i) => (
                  <li key={i} className={ITEM_TEXT}>
                    <span>“{t.sentence}”</span>
                    <span className="ml-1 tabular-nums text-slate-500">({t.chars.toLocaleString()}{unit})</span>
                    {t.reason && <span className="block text-slate-500">{t.reason}</span>}
                  </li>
                ))}
              </ul>
              {fix.after_trim != null && (
                <p className={cn("text-sm font-bold tabular-nums", fix.after_trim_status === "ok" ? "text-eligible" : "text-primary")}>
                  이 문장들을 빼거나 줄이면 {fix.current.toLocaleString()} → {fix.after_trim.toLocaleString()}{unit}
                  {fix.after_trim_status === "ok" ? " (분량 맞음)" : " (아직 넘침, 더 줄여야 해요)"}
                </p>
              )}
            </>
          )}
          {fix.status === "under" && expand.map((e, i) => (
            <p key={i} className={cn(ITEM_TEXT, "text-ink")}><span className="mr-1 font-bold">{e.target}</span>{e.advice}</p>
          ))}
          <p className="text-sm text-slate-500">글자 수는 프로그램이 정확히 센 값이에요. 어떤 문장을 고칠지는 직접 정해 주세요.</p>
        </ResultBlock>
      )}

      {vague.length > 0 && (
        <ResultBlock title="더 구체적으로 쓸 수 있는 문장">
          {/* 왼쪽에 내가 쓴 문장, 오른쪽에 고치면 좋을 방향 (좁은 화면에서는 위아래) */}
          <ul className="flex flex-col gap-3">
            {vague.map((v, i) => (
              <li key={i} className="grid gap-2 sm:grid-cols-2 sm:gap-4">
                <div className="flex flex-col gap-1 rounded-xl border bg-white px-4 py-3">
                  <span className="text-xs font-bold text-slate-500">내가 쓴 문장</span>
                  <p className={cn(ITEM_TEXT, "text-[15px] leading-7 text-ink")}>“{v.sentence}”</p>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-white px-4 py-3">
                  <span className="flex items-center gap-1 text-xs font-bold text-primary"><MessageCircleQuestion className="h-3.5 w-3.5" />이렇게 구체화해 보세요</span>
                  <p className={cn(ITEM_TEXT, "text-[15px] font-semibold leading-7 text-ink")}>{v.question}</p>
                </div>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {planCheck.length > 0 && (
        <ResultBlock title="소재 찾기에서 만든 구성대로 썼는지">
          <ul className="flex flex-col gap-2">
            {planCheck.map((p, i) => (
              <li key={i} className={cn(ITEM_TEXT, "flex flex-wrap items-start gap-2")}>
                <span className={cn("shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold", PLAN_STYLES[p.status])}>{p.status}</span>
                <span className="font-semibold text-ink">{p.step}</span>
                {p.advice && <span className="w-full">{p.advice}</span>}
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {crossCheck.length > 0 && (
        <ResultBlock title="다른 문항과 함께 보면">
          <ul className="flex flex-col gap-2">
            {crossCheck.map((c, i) => (
              <li key={i} className={ITEM_TEXT}>
                <span className={cn("mr-1.5 rounded-lg px-2 py-0.5 text-xs font-bold", CROSS_STYLES[c.type])}>{c.type}</span>
                <span className="text-slate-500">{c.essays.map(essayTitle).join(" · ")}</span>
                <span className="block text-ink">{c.detail}</span>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}
    </div>
  );
}
