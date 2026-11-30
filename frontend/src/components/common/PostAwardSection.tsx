import { CalendarCheck, FileCheck2, GraduationCap, Layers, ListChecks, TriangleAlert } from "lucide-react";
import { scholarshipFileUrl, type ScholarshipDetail } from "@/api/client";
import { EvidenceQuote } from "./EvidenceQuote";
import { cn } from "@/lib/utils";
import { POST_AWARD_KIND_LABELS, postAwardItems, type PostAwardKind } from "@/lib/postAward";

const ICONS: Record<PostAwardKind, typeof Layers> = {
  activity: CalendarCheck,
  duplicate: Layers,
  grade: GraduationCap,
  report: FileCheck2,
  other: ListChecks,
};

/** variant="box": 관리자 화면처럼 흰 상자 안에 제목을 넣는 화면용 */
export function PostAwardSection({ scholarship, className, variant = "plain" }: { scholarship: ScholarshipDetail; className?: string; variant?: "plain" | "box" }) {
  const items = postAwardItems(scholarship);
  if (items.length === 0) return null;

  return (
    <section className={cn(variant === "box" && "surface p-5", className)} aria-labelledby="post-award">
      <h2 id="post-award" className={variant === "box" ? "font-bold" : "text-lg font-extrabold"}>받은 뒤 지킬 것</h2>
      <p className={cn("mt-1 text-slate-600", variant === "box" ? "text-xs" : "text-sm")}>선발된 뒤 재단과 지켜야 하는 약속이에요. 지원하기 전에 미리 확인해 두세요.</p>
      <ul className="mt-3 space-y-3">
        {items.map((item) => {
          const Icon = ICONS[item.kind];
          return (
            <li key={item.key} className="rounded-xl border bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">
                  <Icon className="h-3.5 w-3.5" />{POST_AWARD_KIND_LABELS[item.kind]}
                </span>
                {item.penalty && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-ineligible-line bg-ineligible-soft px-2 py-0.5 text-xs font-bold text-ineligible">
                    <TriangleAlert className="h-3.5 w-3.5" />어기면 반환·자격 정지 등 불이익
                  </span>
                )}
              </div>
              <p className="text-wrap-ko mt-2 font-bold text-slate-900">{item.title}</p>
              {item.detail && <p className="text-wrap-ko mt-1 text-sm leading-6 text-slate-600">{item.detail}</p>}
              {item.evidence && (
                <div className="mt-3">
                  <EvidenceQuote
                    quote={item.evidence}
                    file={item.file}
                    page={item.page}
                    href={item.file ? scholarshipFileUrl(scholarship.id, item.file, item.page) : null}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
