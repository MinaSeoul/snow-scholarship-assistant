import type { ReactNode } from "react";
import { attachmentUrl, type DdayResult, type ScholarshipDetail } from "@/api/client";
import { DetailCard, TextLink } from "@/components/common/DetailParts";
import { formatStamp } from "@/lib/admin/format";
import { formatKoreanDate, safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";

type Dday = NonNullable<DdayResult["school"]>;

function daysText(info: Dday): string {
  if (info.closed) return "마감";
  return info.days_left === 0 ? "오늘 마감" : `${info.days_left}일 남음`;
}

function DeadlineLine({ name, info }: { name?: string; info: Dday }) {
  const time = info.deadline.slice(11, 16);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      {name && <span className="text-xs font-medium text-slate-500">{name}</span>}
      <span>{formatKoreanDate(info.deadline)}{time && time !== "23:59" && ` ${time}`}</span>
      <span className={cn("text-xs font-bold", info.closed ? "text-slate-500" : "text-primary")}>{daysText(info)}</span>
    </span>
  );
}

export function Deadline({ dday, rolling }: { dday: DdayResult; rolling: boolean }) {
  const { school, foundation } = dday;
  if (!school && !foundation) return <>{rolling ? "상시 모집" : "공고 확인 필요"}</>;
  const both = Boolean(school && foundation);
  return (
    <>
      {school && <DeadlineLine name={both ? "교내" : undefined} info={school} />}
      {foundation && <DeadlineLine name={both ? "재단" : undefined} info={foundation} />}
    </>
  );
}

const PART_BREAK = / \/ |, | (?=또는 )/g;
const INLINE_LABEL = 6;
const LINE_WIDTH = 15.5;

type FactPart = { label: string | null; main: string; note: string | null };

function textWidth(text: string): number {
  return [...text].reduce((sum, char) => sum + (/[가-힣]/.test(char) ? 0.9 : /[0-9A-Za-z%~+]/.test(char) ? 0.6 : 0.35), 0);
}

function splitParts(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const found of value.matchAll(PART_BREAK)) {
    const before = value.slice(0, found.index);
    if (before.split("(").length !== before.split(")").length) continue;
    parts.push(value.slice(start, found.index));
    start = found.index + found[0].length;
  }
  return [...parts, value.slice(start)];
}

function readPart(part: string): FactPart {
  const labelled = part.match(/^([^:()]+): (.+)$/);
  const splitLabel = labelled !== null && labelled[1].length > INLINE_LABEL;
  const text = splitLabel ? labelled[2] : part;
  const label = splitLabel ? labelled[1] : null;
  const plus = text.indexOf(" + ");
  if (plus > 0) return { label, main: text.slice(0, plus), note: text.slice(plus + 1) };
  const note = text.match(/^([^()]+?)\s*(\((?:[^()]|\([^()]*\))+\))$/);
  if (note && textWidth(text) > LINE_WIDTH) return { label, main: note[1], note: note[2] };
  return { label, main: text, note: null };
}

export function FactText({ value }: { value?: string | null }) {
  if (!value) return <>공고 확인 필요</>;
  return (
    <span className="grid gap-1 [text-wrap:balance]">
      {splitParts(value).map((part, index) => {
        const { label, main, note } = readPart(part);
        return (
          <span key={index} className="block">
            {label && <span className="block text-[13px] font-medium leading-5 text-slate-600">{label}</span>}
            <span className="block">{main}</span>
            {note && <span className="block text-[13px] font-medium leading-5 text-slate-600">{note}</span>}
          </span>
        );
      })}
    </span>
  );
}

export function recommendationText(scholarship: ScholarshipDetail): string {
  const recommendation = scholarship.application?.recommendation;
  if (recommendation?.required === false) return "필요 없음";
  if (!recommendation?.required) return "공고 확인 필요";
  return `필요${recommendation.from ? ` · ${recommendation.from}` : ""}`;
}

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[7rem_minmax(0,1fr)] border-b border-slate-100 py-2.5", wide && "sm:col-span-2")}>
      <dt className="text-xs leading-6 text-slate-500">{label}</dt>
      <dd className="text-wrap-ko text-sm font-bold leading-6 text-slate-900">{children}</dd>
    </div>
  );
}

export function SummaryCard({ scholarship, dday }: { scholarship: ScholarshipDetail; dday: DdayResult }) {
  const sourceUrl = safeUrl(scholarship.source_url?.split(" | ")[0].trim());
  const attachments = scholarship.attachments ?? [];
  const files = attachments.filter((a) => a.available);
  const hiddenCount = attachments.length - files.length;
  const verified = scholarship.last_verified_at ?? scholarship.review?.reviewed_at;
  const { contact_email: email, contact_phone: phone } = scholarship;

  return (
    <DetailCard className="mb-9">
      <dl className="-mb-px grid px-4 pt-1 sm:grid-cols-2 sm:gap-x-8 sm:px-5">
        <Fact label="마감"><Deadline dday={dday} rolling={scholarship.rolling ?? false} /></Fact>
        <Fact label="선발 규모"><FactText value={scholarship.quota} /></Fact>
        <Fact label="지원 금액" wide><FactText value={scholarship.amount} /></Fact>
        <Fact label="추천서"><FactText value={recommendationText(scholarship)} /></Fact>
        <Fact label="유형">{scholarship.category} 장학금</Fact>
        <Fact label="기관" wide={!email && !phone}>{scholarship.organization}</Fact>
        {(email || phone) && (
          <Fact label="제출·문의">
            <span className="flex flex-wrap gap-x-3">
              {email && <a href={`mailto:${email}`} className="break-all text-primary hover:underline">{email}</a>}
              {phone && <span>{phone}</span>}
            </span>
          </Fact>
        )}
      </dl>
      <div className="relative grid gap-x-8 gap-y-2 border-t border-slate-100 bg-purple-50 px-4 py-3 text-xs leading-5 sm:grid-cols-2 sm:px-5">
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <span className="text-slate-500">첨부파일</span>
          <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
            {files.map((file) => (
              <a key={file.name} href={attachmentUrl(scholarship, file.name) ?? undefined} target="_blank" rel="noreferrer" title={file.name} className="max-w-full truncate font-bold text-primary hover:underline">{file.label}</a>
            ))}
            {hiddenCount > 0 && <span className="text-slate-500">{files.length > 0 && "나머지 "}{hiddenCount}개는 공고 원문에서 확인</span>}
            {attachments.length === 0 && <span className="text-slate-500">없음</span>}
          </div>
        </div>
        <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <span className="text-slate-500">공고 자료</span>
          <div className="flex min-w-0 flex-wrap justify-between gap-x-3 gap-y-1">
            {sourceUrl ? <TextLink href={sourceUrl}>공고 원문</TextLink> : <span className="text-slate-500">{scholarship.notice_text ? "아래 공고 내용을 확인해 주세요" : "등록된 원문이 없어요"}</span>}
            {verified && <span className="text-slate-500">정보 확인 {formatStamp(verified)}</span>}
          </div>
        </div>
      </div>
    </DetailCard>
  );
}
