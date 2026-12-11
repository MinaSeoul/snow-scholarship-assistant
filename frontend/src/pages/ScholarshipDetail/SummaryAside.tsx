import { DdayBadge } from "@/components/common/DdayBadge";
import type { ReactNode } from "react";
import { attachmentUrl, type DdayResult, type ScholarshipDetail } from "@/api/client";
import { TextLink } from "@/components/common/DetailParts";
import { Button } from "@/components/ui/button";
import { formatStamp } from "@/lib/admin/format";
import { safeUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Amount, Deadline, recommendationText } from "./SummaryCard";

const UNKNOWN = "공고 확인 필요";

function Fact({ label, children, muted }: { label: string; children: ReactNode; muted?: boolean }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className={cn("text-wrap-ko min-w-0", muted ? "text-slate-400" : "font-bold text-slate-900")}>{children}</dd>
    </>
  );
}

/**
 * 장학금 상세 오른쪽 요약 카드 (데스크톱에서는 스크롤해도 따라온다)
 * 장학금 요약만 보여 주고, 판정은 왼쪽 「자격 조건」에 둔다. 시안: Claude Design 「SSA 장학금 상세 페이지 시안」 A안
 */
export function SummaryAside({ scholarship, dday, onAsk, onPrepare }: {
  scholarship: ScholarshipDetail;
  dday: DdayResult;
  onAsk: () => void;
  onPrepare: () => void;
}) {
  const sourceUrl = safeUrl(scholarship.source_url?.split(" | ")[0].trim());
  const attachments = scholarship.attachments ?? [];
  const files = attachments.filter((a) => a.available);
  const hiddenCount = attachments.length - files.length;
  const verified = scholarship.last_verified_at ?? scholarship.review?.reviewed_at;
  const { contact_email: email, contact_phone: phone } = scholarship;
  const recommendation = recommendationText(scholarship);
  const noDeadline = !dday.school && !dday.foundation && !scholarship.rolling;
  // 배지는 목록 카드와 같은 기준: 남은 마감 중 가장 가까운 것, 다 지났으면 「마감」
  const deadlines = [dday.school, dday.foundation].filter((d): d is NonNullable<typeof d> => Boolean(d));
  const badge = deadlines.filter((d) => !d.closed).sort((a, b) => a.days_left - b.days_left)[0] ?? deadlines[0] ?? null;

  return (
    <aside className="lg:sticky lg:top-24 lg:-mx-3 lg:max-h-[calc(100vh-7rem)] lg:w-[23.5rem] lg:shrink-0 lg:overflow-y-auto lg:px-3 lg:pb-6">
      {/* 위 메뉴 바(h-16, sticky)에 가리지 않게 그 아래(top-24)에 붙는다. 화면이 낮아도 잘리지 않게 카드 안에서 스크롤 */}
      <div className="rounded-2xl border bg-white p-5 shadow-[0_6px_24px_rgba(56,0,75,0.06)] sm:p-6">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <p className="text-[13px] font-bold text-slate-500">장학금 요약</p>
          {(badge || scholarship.rolling) && (
            <DdayBadge label={badge?.label} deadline={badge?.deadline.replace("T", " ")} isClosed={badge?.closed} rolling={!badge && Boolean(scholarship.rolling)} />
          )}
        </div>
        <dl className="mb-5 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-sm leading-6">
          <Fact label="마감" muted={noDeadline}><span className="grid gap-0.5"><Deadline dday={dday} rolling={scholarship.rolling ?? false} /></span></Fact>
          <Fact label="지원 금액" muted={!scholarship.amount}><Amount value={scholarship.amount} /></Fact>
          <Fact label="선발 규모" muted={!scholarship.quota}>{scholarship.quota || UNKNOWN}</Fact>
          <Fact label="추천서" muted={recommendation === UNKNOWN}>{recommendation}</Fact>
          {(email || phone) && (
            <Fact label="제출·문의">
              <span className="flex flex-wrap gap-x-3 font-medium">
                {email && <a href={`mailto:${email}`} className="break-all text-primary hover:underline">{email}</a>}
                {phone && <span>{phone}</span>}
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
        <div className="grid gap-2">
          <Button size="lg" className="h-12 text-base" onClick={onAsk}>AI 자격 진단</Button>
          <Button size="lg" variant="outline" className="h-12 text-base" onClick={onPrepare}>지원 준비하기</Button>
        </div>
      </div>
      <p className="mt-3 px-1.5 text-xs leading-5 text-slate-500">
        {verified && <>정보 확인 {formatStamp(verified)} · </>}
        판정은 공고 조건과 포털 정보를 코드로 비교한 결과예요. 지원 전 원문을 꼭 확인해 주세요.
      </p>
    </aside>
  );
}
