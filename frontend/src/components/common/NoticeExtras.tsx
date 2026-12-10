import { Paperclip } from "lucide-react";
import { attachmentUrl, type ExtraNote, type ScholarshipDetail } from "@/api/client";
import { cn } from "@/lib/utils";

export function AttachmentLinks({ scholarship, className }: { scholarship: ScholarshipDetail; className?: string }) {
  const all = scholarship.attachments ?? [];
  if (all.length === 0) return null;
  const files = all.filter((a) => a.available);
  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-xs", className)}>
      <span className="inline-flex items-center gap-1 font-bold text-slate-500"><Paperclip className="h-3.5 w-3.5" />첨부파일</span>
      {files.map((a) => (
        <a
          key={a.name}
          href={attachmentUrl(scholarship, a.name) ?? undefined}
          target="_blank"
          rel="noreferrer"
          title={a.name}
          className="inline-flex min-h-8 max-w-full items-center rounded-full border border-brand-line bg-white px-3 font-semibold text-brand hover:bg-brand-soft"
        >
          <span className="truncate">{a.label}</span>
        </a>
      ))}
      {files.length < all.length && <span className="text-slate-500">{files.length === 0 ? "" : "나머지 "}첨부파일 {all.length - files.length}개는 공고 원문에서 확인해 주세요.</span>}
    </div>
  );
}

export function ContactLinks({ scholarship: s }: { scholarship: ScholarshipDetail }) {
  if (!s.contact_email && !s.contact_phone) return null;
  return (
    <div className="sm:col-span-2">
      <dt className="text-xs font-bold text-slate-500">제출·문의처</dt>
      <dd className="mt-1 flex flex-wrap gap-x-3 font-semibold">
        {s.contact_email && <a href={`mailto:${s.contact_email}`} className="break-all text-primary hover:underline">{s.contact_email}</a>}
        {s.contact_phone && <span>{s.contact_phone}</span>}
      </dd>
    </div>
  );
}

export function ExtraNotesSection({ notes, className, variant = "plain" }: { notes?: ExtraNote[] | null; className?: string; variant?: "plain" | "box" }) {
  if (!notes || notes.length === 0) return null;
  return (
    <section className={cn(variant === "box" && "surface p-5", className)} aria-labelledby="extra-notes">
      <h2 id="extra-notes" className={variant === "box" ? "font-bold" : "text-lg font-extrabold"}>기타 확인 사항</h2>
      {variant === "plain" && <p className="mt-1 text-sm text-slate-600">장학팀이 알려 주는 내용이에요. 지원하기 전에 확인해 주세요.</p>}
      <ul className={variant === "box" ? "mt-4 space-y-4" : "mt-3 space-y-3"}>
        {notes.map((note, i) => (
          <li key={i} className={variant === "box" ? "border-t border-slate-100 pt-4 first:border-t-0 first:pt-0" : "surface p-4"}>
            <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{note.kind}</span>
            <p className="text-wrap-ko mt-2 whitespace-pre-line break-words text-sm leading-6 text-slate-800">{note.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
