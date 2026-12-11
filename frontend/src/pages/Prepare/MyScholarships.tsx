import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { ApplicationEntry } from "@/api/client";
import { AwardResultForm } from "@/components/common/AwardResultForm";
import { EmptyState } from "@/components/common/EmptyState";
import { ListItemCard } from "@/components/common/ListItemCard";
import { Loading } from "@/components/common/Loading";
import { SectionTitle } from "@/components/common/SectionTitle";
import { Button } from "@/components/ui/button";
import { APPLICATION_STATUS_LABELS, formatWon, useApplications } from "@/lib/applications";
import { deadlineRank, nextDeadline } from "@/lib/deadline";
import { cn } from "@/lib/utils";

// 나의 장학금: 지원하기로 한 장학금(지원 준비 중)과 결과(수혜 확정·선발되지 않음)
// 결과가 나왔을 시기(합격 발표 다음 날, 없으면 마감 뒤 30일)가 지난 공고는 맨 위에서 수혜 여부를 묻는다

type Row = ApplicationEntry & { item: NonNullable<ApplicationEntry["item"]> };

function prepareHref(id: string) {
  return `/prepare?scholarship_id=${encodeURIComponent(id)}`;
}

function shortDate(iso: string | null): string {
  if (!iso) return "";
  const [, m, d] = iso.slice(0, 10).split("-");
  return `${Number(m)}월 ${Number(d)}일`;
}

function Footer({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "ask" | "awarded" }) {
  return (
    <div
      className={cn(
        "-mx-4 -mb-4 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t px-4 py-2.5 sm:-mx-5 sm:-mb-5 sm:px-5",
        tone === "ask" ? "border-check-line bg-check-soft/60" : tone === "awarded" ? "border-eligible-line bg-eligible-soft/60" : "border-slate-100 bg-slate-50/70",
      )}
    >
      {children}
    </div>
  );
}

export function MyScholarships({ studentId }: { studentId: string }) {
  const navigate = useNavigate();
  const { items, loading, error, actionError, reload, update, cancel, isBusy } = useApplications(studentId);
  const [answering, setAnswering] = useState<string | null>(null);

  const groups = useMemo(() => {
    const rows = items.filter((a): a is Row => a.item !== null);
    const byDeadline = (list: Row[]) =>
      list
        .map((row) => ({ row, deadline: nextDeadline(row.item) }))
        .sort((a, b) => deadlineRank(a.row.item, a.deadline) - deadlineRank(b.row.item, b.deadline))
        .map(({ row }) => row);
    return {
      ask: byDeadline(rows.filter((a) => a.status === "applying" && a.ask_due)),
      applying: byDeadline(rows.filter((a) => a.status === "applying" && !a.ask_due)),
      awarded: rows.filter((a) => a.status === "awarded"),
      notAwarded: rows.filter((a) => a.status === "not_awarded"),
      missing: items.length - rows.length,
    };
  }, [items]);

  if (loading) return <Loading label="나의 장학금을 불러오고 있어요." />;
  if (error) return <EmptyState title="나의 장학금을 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void reload()} />;
  if (items.length === 0) {
    return (
      <EmptyState
        title="아직 지원 준비 중인 장학금이 없어요"
        description="관심 공고나 장학금 상세 화면에서 「지원 준비 시작」을 누르면 여기에 모여요."
        actionLabel="관심 공고 보기"
        onAction={() => navigate("/saved")}
      />
    );
  }

  const confirmCancel = (row: Row) => {
    const back = row.from_scrap ? " 관심 공고로 돌아가요." : "";
    if (window.confirm(`「${row.item.name}」 지원 준비를 취소할까요?${back}`)) void cancel(row.scholarship_id);
  };

  const card = (row: Row, footer: ReactNode) => (
    <ListItemCard
      key={row.scholarship_id}
      item={row.item}
      deadline={nextDeadline(row.item)}
      detailHref={prepareHref(row.scholarship_id)}
      actionLabel="준비하기"
      footer={footer}
    />
  );

  const grid = (rows: Row[], footerOf: (row: Row) => ReactNode) => (
    <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">{rows.map((row) => card(row, footerOf(row)))}</div>
  );

  const resultAgain = (row: Row) => (
    <Button size="sm" variant="ghost" disabled={isBusy(row.scholarship_id)} onClick={() => void update(row.scholarship_id, { status: "applying" })}>
      결과 고치기
    </Button>
  );

  return (
    <div className="space-y-8">
      {actionError && (
        <p role="alert" className="rounded-lg border border-ineligible-line bg-ineligible-soft px-4 py-2.5 text-sm text-ineligible">
          {actionError}
        </p>
      )}

      {groups.ask.length > 0 && (
        <section aria-labelledby="my-ask">
          <SectionTitle id="my-ask" count={groups.ask.length} className="mb-1">결과를 알려 주세요</SectionTitle>
          <p className="mb-3 text-xs text-slate-500">결과가 나왔을 시기예요. 받으셨는지 알려 주시면 지원 기록이 정리되고, 수혜 확정은 장학팀 수혜 학생 명단에 들어가요.</p>
          {grid(groups.ask, (row) => (
            <Footer tone="ask">
              <span className="text-xs font-semibold text-slate-700">이 장학금을 받으셨나요?</span>
              <AwardResultForm scholarshipId={row.scholarship_id} />
            </Footer>
          ))}
        </section>
      )}

      <section aria-labelledby="my-applying">
        <SectionTitle id="my-applying" count={groups.applying.length} className="mb-3">지원 준비 중</SectionTitle>
        {groups.applying.length > 0 ? (
          grid(groups.applying, (row) =>
            answering === row.scholarship_id ? (
              <Footer>
                <span className="text-xs font-semibold text-slate-700">결과를 알려 주세요</span>
                <AwardResultForm scholarshipId={row.scholarship_id} onDone={() => setAnswering(null)} />
                <Button size="sm" variant="ghost" onClick={() => setAnswering(null)}>닫기</Button>
              </Footer>
            ) : (
              <Footer>
                <span className="text-xs text-slate-500">{row.ask_from ? `${shortDate(row.ask_from)}부터 결과를 여쭤볼게요` : "지원 준비 중이에요"}</span>
                <span className="flex items-center gap-1">
                  <Button size="sm" variant="outline" onClick={() => setAnswering(row.scholarship_id)}>결과 입력</Button>
                  <Button size="sm" variant="ghost" className="text-slate-500" disabled={isBusy(row.scholarship_id)} onClick={() => confirmCancel(row)}>취소</Button>
                </span>
              </Footer>
            ),
          )
        ) : (
          <p className="text-sm text-slate-500">지금 준비 중인 장학금이 없어요. 관심 공고에서 「지원 준비 시작」을 눌러 보세요.</p>
        )}
      </section>

      {groups.awarded.length > 0 && (
        <section aria-labelledby="my-awarded">
          <SectionTitle id="my-awarded" count={groups.awarded.length} className="mb-3">{APPLICATION_STATUS_LABELS.awarded}</SectionTitle>
          {grid(groups.awarded, (row) => (
            <Footer tone="awarded">
              <span className="text-xs font-bold text-eligible">
                {APPLICATION_STATUS_LABELS.awarded}
                {formatWon(row.amount) ? ` · ${formatWon(row.amount)}` : ""}
                {row.result_at ? <span className="ml-1.5 font-normal text-slate-500">{shortDate(row.result_at)} 입력</span> : null}
              </span>
              {resultAgain(row)}
            </Footer>
          ))}
        </section>
      )}

      {groups.notAwarded.length > 0 && (
        <section aria-labelledby="my-not-awarded">
          <SectionTitle id="my-not-awarded" count={groups.notAwarded.length} className="mb-3">{APPLICATION_STATUS_LABELS.not_awarded}</SectionTitle>
          {grid(groups.notAwarded, (row) => (
            <Footer>
              <span className="text-xs text-slate-500">{APPLICATION_STATUS_LABELS.not_awarded}</span>
              {resultAgain(row)}
            </Footer>
          ))}
        </section>
      )}

      {groups.missing > 0 && (
        <p className="text-xs text-slate-500">지원한 공고 중 {groups.missing}건은 장학팀이 확인 중이거나 내려간 공고라 보여 드리지 못했어요.</p>
      )}
    </div>
  );
}
