import type { DdayResult, ScholarshipDetail } from "@/api/client";
import { formatKoreanDate } from "@/lib/format";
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
  if (!school && !foundation) return <>{rolling ? "상시 모집" : "문의 필요"}</>;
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
  if (!value) return <>문의 필요</>;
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
  if (!recommendation?.required) return "문의 필요";
  return `필요${recommendation.from ? ` · ${recommendation.from}` : ""}`;
}
