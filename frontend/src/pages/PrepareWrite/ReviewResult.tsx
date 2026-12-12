import { Check, Minus, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewResponse } from "@/api/client";
import { DetailCard, DetailItem, ITEM_TEXT } from "@/components/common/DetailParts";
import { cn } from "@/lib/utils";

/** 공고 상세의 자격 조건 줄과 같은 표시: 충족 ✓ 초록, 확인 ? 보라, 미충족 ✕ 적갈색, 참고 – 회색 */
const MARK = {
  ok: { icon: <Check className="h-5 w-5" strokeWidth={2.75} />, className: "text-eligible" },
  ask: { icon: "?", className: "text-primary" },
  bad: { icon: <X className="h-5 w-5" strokeWidth={2.75} />, className: "text-ineligible" },
  note: { icon: <Minus className="h-5 w-5" strokeWidth={2.75} />, className: "text-slate-500" },
};
const PLAN_MARK: Record<string, keyof typeof MARK> = { 있음: "ok", 약함: "ask", 없음: "bad" };
const CROSS_MARK: Record<string, keyof typeof MARK> = { 중복: "ask", 불일치: "bad", 빠짐: "note" };

function unitLabel(unit: "chars" | "bytes" | null | undefined) {
  return unit === "bytes" ? "바이트" : "자";
}

/** 점검 결과 한 덩어리: 공고 상세의 제출 서류 묶음 제목처럼 작은 보라 굵은 글씨, 덩어리 사이는 옅은 구분선 */
function ResultBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <h4 className="text-[13px] font-bold text-purple-600">{title}</h4>
      {children}
    </section>
  );
}

/** 초안 점검 결과 (총평·분량 맞추기·구체화 질문·구성 점검·다른 문항 비교). 평가 요소별 결과는 문항 카드에 붙여 보여 준다. */
export function ReviewResult({ result, essayTitle }: { result: ReviewResponse; essayTitle: (index: number) => string }) {
  const count = result.count;
  const unit = unitLabel(count.limit_unit);
  const fix = result.length_fix;
  const trim = fix?.trim ?? [];
  const expand = fix?.expand ?? [];
  const vague = result.vague ?? [];
  const planCheck = result.plan_check ?? [];
  const crossCheck = result.cross_check ?? [];
  return (
    <div className="flex flex-col divide-y divide-slate-100">
      <ResultBlock title="총평">
        <p className={cn(ITEM_TEXT, "text-[15px] leading-7 text-ink")}>{result.summary}</p>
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
                  <span className="text-xs font-bold text-primary">이렇게 구체화해 보세요</span>
                  <p className={cn(ITEM_TEXT, "text-[15px] font-semibold leading-7 text-ink")}>{v.question}</p>
                </div>
              </li>
            ))}
          </ul>
        </ResultBlock>
      )}

      {planCheck.length > 0 && (
        <ResultBlock title="소재 찾기에서 만든 구성대로 썼는지">
          <DetailCard>
            <ul className="divide-y divide-slate-100">
              {planCheck.map((p, i) => (
                <DetailItem key={i} icon={MARK[PLAN_MARK[p.status] ?? "note"].icon} iconClassName={MARK[PLAN_MARK[p.status] ?? "note"].className} title={p.step} aside={<span className="text-sm font-bold text-slate-600">{p.status}</span>}>
                  {p.advice && <p className={cn(ITEM_TEXT, "mt-0.5")}>{p.advice}</p>}
                </DetailItem>
              ))}
            </ul>
          </DetailCard>
        </ResultBlock>
      )}

      {crossCheck.length > 0 && (
        <ResultBlock title="다른 문항과 함께 보면">
          <DetailCard>
            <ul className="divide-y divide-slate-100">
              {crossCheck.map((c, i) => (
                <DetailItem key={i} icon={MARK[CROSS_MARK[c.type] ?? "note"].icon} iconClassName={MARK[CROSS_MARK[c.type] ?? "note"].className} title={c.type} aside={<span className="text-sm font-medium text-slate-600">{c.essays.map(essayTitle).join(" · ")}</span>}>
                  <p className={cn(ITEM_TEXT, "mt-0.5 text-ink")}>{c.detail}</p>
                </DetailItem>
              ))}
            </ul>
          </DetailCard>
        </ResultBlock>
      )}
    </div>
  );
}
