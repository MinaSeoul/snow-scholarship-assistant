import { AlertToggle } from "@/components/common/AlertToggle";
import { ApplyButton, PrepareButton } from "@/components/common/ApplyButton";
import { SectionTitle } from "@/components/common/SectionTitle";
import { ScrapButton } from "@/components/common/ScrapButton";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { attachmentUrl, type DdayResult, type ScholarshipDetail } from "@/api/client";
import { TextLink } from "@/components/common/DetailParts";
import { Button } from "@/components/ui/button";
import { formatStamp } from "@/lib/admin/format";
import { formatKoreanDate, safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Deadline, FactText, recommendationText } from "./SummaryCard";

const UNKNOWN = "문의 필요";
/** lg:top-24 (위 메뉴 바 아래) */
const STICKY_TOP = 96;

function Fact({ label, children, muted }: { label: string; children: ReactNode; muted?: boolean }) {
  return (
    <>
      <dt className="font-medium text-slate-600">{label}</dt>
      <dd className={cn("text-wrap-ko min-w-0", muted ? "font-medium text-slate-500" : "font-bold text-slate-900")}>{children}</dd>
    </>
  );
}

/**
 * 장학금 상세 오른쪽 요약 카드 (데스크톱에서는 스크롤해도 따라온다)
 * 장학금 요약만 보여 주고, 판정은 왼쪽 「자격 조건」에 둔다. 시안: Claude Design 「SSA 장학금 상세 페이지 시안」 A안
 */
export function SummaryAside({ scholarship, dday, onAsk, onPrepare, chatOpen = false, chat }: {
  scholarship: ScholarshipDetail;
  dday: DdayResult;
  onAsk: () => void;
  onPrepare: () => void;
  /** 상담 창이 열려 있으면 데스크톱에서 요약을 접고 그 아래를 상담 창이 채운다 */
  chatOpen?: boolean;
  /** 이 칸 안에 붙일 상담 창 (ChatLauncher docked) */
  chat?: ReactNode;
}) {
  const sourceUrl = safeUrl(scholarship.source_url?.split(" | ")[0].trim());
  const attachments = scholarship.attachments ?? [];
  const files = attachments.filter((a) => a.available);
  const hiddenCount = attachments.length - files.length;
  const verified = scholarship.last_verified_at ?? scholarship.review?.reviewed_at;
  const { contact_email: email, contact_phone: phone } = scholarship;
  const recommendation = recommendationText(scholarship);
  const noDeadline = !dday.school && !dday.foundation && !scholarship.rolling;

  const deadline = nearestDeadline(dday, scholarship.rolling ?? false);
  const facts = (
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm leading-6">
        <Fact label="마감" muted={noDeadline}><span className="grid gap-0.5"><Deadline dday={dday} rolling={scholarship.rolling ?? false} /></span></Fact>
        <Fact label="지원 금액" muted={!scholarship.amount}><FactText value={scholarship.amount} /></Fact>
        <Fact label="선발 규모" muted={!scholarship.quota}><FactText value={scholarship.quota} /></Fact>
        <Fact label="추천서" muted={recommendation === UNKNOWN}><FactText value={recommendation} /></Fact>
        {(email || phone) && (
          <Fact label="제출·문의">
            <span className="grid justify-items-start font-medium">
              {phone && <span>{phone}</span>}
              {email && <a href={`mailto:${email}`} className="break-all text-primary hover:underline">{email}</a>}
            </span>
          </Fact>
        )}
        <Fact label="자료">
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {files.map((file) => (
              <a key={file.name} href={attachmentUrl(scholarship, file.name) ?? undefined} target="_blank" rel="noreferrer" title={file.name} className="max-w-full truncate font-bold text-primary hover:underline">{file.label}</a>
            ))}
            {sourceUrl && <TextLink href={sourceUrl}>원문</TextLink>}
            {hiddenCount > 0 && <span className="font-medium text-slate-500">{files.length > 0 && "나머지 "}{hiddenCount}개는 원문에서 확인</span>}
            {files.length === 0 && !sourceUrl && hiddenCount === 0 && <span className="font-medium text-slate-400">{scholarship.notice_text ? "왼쪽 공고 내용을 확인해 주세요" : "등록된 자료가 없어요"}</span>}
          </span>
        </Fact>
      </dl>
  );
  const given = [dday.school, dday.foundation].filter((d) => d != null);
  const closed = given.length > 0 && given.every((d) => d.closed);
  const saveButtons = (
    <span className="flex items-center">
      <ApplyButton scholarshipId={scholarship.id} statusOnly className="mr-1" />
      {!closed && <AlertToggle scholarshipId={scholarship.id} scholarshipName={scholarship.name} />}
      <ScrapButton scholarshipId={scholarship.id} scholarshipName={scholarship.name} />
    </span>
  );

  // 데스크톱에서 상담을 열면: 요약은 한 줄로 접고(눌러서 펼침), 남은 높이를 상담 창이 채운다.
  // 칸 높이 = 화면 아래까지 남은 높이. 처음엔 칸이 화면 중간에서 시작하므로 스크롤할 때마다 다시 잰다
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = asideRef.current;
    if (!chatOpen || !el) return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!window.matchMedia("(min-width: 1024px)").matches) {
          el.style.height = "";
          return;
        }
        const top = Math.max(el.getBoundingClientRect().top, STICKY_TOP);
        el.style.height = `${Math.max(window.innerHeight - top - 16, 420)}px`;
      });
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      el.style.height = "";
    };
  }, [chatOpen]);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [chatOpen]);

  return (
    <aside
      ref={asideRef}
      className={cn(
        "lg:sticky lg:top-24 lg:-mx-3 lg:mt-10 lg:w-[24rem] lg:shrink-0 lg:px-3",
        chatOpen ? "lg:flex lg:flex-col lg:gap-3 lg:pb-1" : "lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pb-6",
      )}
    >
      {/* 위 메뉴 바(h-16, sticky)에 가리지 않게 그 아래(top-24)에 붙는다 */}
      {chatOpen ? (
        // 상담 중: 접힌 요약 한 줄 (누르면 펼침). 좁은 화면에서는 상담이 전체 화면이라 요약 카드를 그대로 둔다
        <div className="surface shrink-0">
          <div className="flex items-center gap-1 py-1.5 pl-2 pr-3">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-purple-50"
            >
              <span className="shrink-0 text-[13px] font-bold text-slate-500">장학금 요약</span>
              {deadline && <span className="truncate text-[13px] font-bold text-primary">{deadline}</span>}
              <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 text-slate-500 transition-transform", expanded && "rotate-180")} aria-hidden />
            </button>
            {saveButtons}
          </div>
          {expanded && (
            <div className="max-h-[45vh] overflow-y-auto border-t border-slate-100 px-5 pb-5 pt-4">
              {facts}
              <PrepareButton scholarshipId={scholarship.id} scholarshipName={scholarship.name} onPrepare={onPrepare} className="mt-5 h-11 w-full text-base" />
            </div>
          )}
        </div>
      ) : null}
      <div className={cn("surface p-5", chatOpen && "lg:hidden")}>
        {/* 머리: 「장학금 요약」 왼쪽, 알림·책갈피 오른쪽. 남은 날은 마감 줄의 「n일 남음」으로만 보여 준다 */}
        <div className="mb-3.5 flex flex-wrap items-center gap-2">
          <SectionTitle>장학금 요약</SectionTitle>
          <span className="ml-auto">{saveButtons}</span>
        </div>
        <div className="mb-5">{facts}</div>
        <div className="grid gap-2">
          <Button size="lg" className="h-12 text-base" onClick={onAsk}>AI 자격 진단</Button>
          <PrepareButton scholarshipId={scholarship.id} scholarshipName={scholarship.name} onPrepare={onPrepare} className="h-12 text-base" />
        </div>
        {verified && <p className="mt-3 text-center text-[13px] font-medium leading-5 text-slate-500">정보 확인 {formatStamp(verified)}</p>}
      </div>
      {chat}
    </aside>
  );
}

/** 접힌 요약 줄에 쓰는 마감: 남은 마감 중 가장 가까운 것 「12월 11일 (금) · 오늘 마감」 */
function nearestDeadline(dday: DdayResult, rolling: boolean): string | null {
  const all = [dday.school, dday.foundation].filter((d): d is NonNullable<typeof d> => Boolean(d));
  const open = all.filter((d) => !d.closed).sort((a, b) => a.days_left - b.days_left)[0];
  if (open) return `${formatKoreanDate(open.deadline)} · ${open.days_left === 0 ? "오늘 마감" : `${open.days_left}일 남음`}`;
  if (all.length > 0) return "마감";
  return rolling ? "상시 모집" : null;
}
