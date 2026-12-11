import { useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { ApplicationEntry } from "@/api/client";
import { AwardResultDialog } from "@/components/common/AwardResultDialog";
import { FilterSelect } from "@/components/admin/QueueFilters";
import { EmptyState } from "@/components/common/EmptyState";
import { FilterTabs, type FilterTab } from "@/components/common/FilterPanel";
import { ListItemCard } from "@/components/common/ListItemCard";
import { Loading } from "@/components/common/Loading";
import { Count, SECTION_TITLE, SectionTitle } from "@/components/common/SectionTitle";
import { APPLICATION_STATUS_LABELS, formatWon, useApplications } from "@/lib/applications";
import { deadlineRank, nextDeadline } from "@/lib/deadline";
import { cn } from "@/lib/utils";

// 나의 장학금: 지원하기로 한 장학금(지원 준비 중)과 결과(수혜 확정·선발되지 않음)
// 결과가 나왔을 시기(합격 발표 다음 날, 없으면 마감 뒤 30일)가 지난 공고는 맨 위에서 수혜 결과를 묻는다

type Row = ApplicationEntry & { item: NonNullable<ApplicationEntry["item"]> };

/** 상태 탭: 결과 입력(결과 발표 시기가 지난 지원 준비 중) / 준비 중 / 수혜 확정 / 선발 안 됨 */
type Tab = "all" | "ask" | "applying" | "awarded" | "not_awarded";
type Sort = "deadline" | "recent";

const TAB_KEYS: Tab[] = ["all", "ask", "applying", "awarded", "not_awarded"];
const TAB_LABELS: Record<Tab, string> = { all: "전체", ask: "결과 입력", applying: "준비 중", awarded: "수혜 확정", not_awarded: "선발 안 됨" };
const TAB_UNDERLINE: Partial<Record<Tab, string>> = {
  ask: "border-check-solid text-check",
  awarded: "border-eligible-solid text-eligible",
  not_awarded: "border-slate-400 text-slate-600",
};
const SORTS: [Sort, string][] = [["deadline", "마감 임박순"], ["recent", "최근 추가순"]];

function groupOf(row: Row): Exclude<Tab, "all"> {
  if (row.status === "applying") return row.ask_due ? "ask" : "applying";
  return row.status === "awarded" ? "awarded" : "not_awarded";
}

function sortRows(rows: Row[], sort: Sort): Row[] {
  if (sort === "recent") {
    // 결과를 입력한 공고는 입력한 때, 나머지는 지원을 시작한 때가 최근인 순서
    const at = (r: Row) => r.result_at ?? r.applied_at ?? "";
    return [...rows].sort((a, b) => at(b).localeCompare(at(a)));
  }
  return rows
    .map((row) => ({ row, deadline: nextDeadline(row.item) }))
    .sort((a, b) => deadlineRank(a.row.item, a.deadline) - deadlineRank(b.row.item, b.deadline))
    .map(({ row }) => row);
}

function prepareHref(id: string) {
  return `/prepare?scholarship_id=${encodeURIComponent(id)}`;
}

/** 공고 카드 아래 줄: 팀 공통 카드처럼 얇은 구분선 + 글자 버튼 (관심 공고의 「지원 준비 시작」과 같은 모양) */
function CardActions({ children }: { children: ReactNode }) {
  return <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 border-t border-purple-100 pt-2">{children}</div>;
}

function TextButton({ children, onClick, disabled, tone = "primary" }: { children: ReactNode; onClick: () => void; disabled?: boolean; tone?: "primary" | "muted" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "-mb-1 inline-flex h-9 items-center rounded-lg px-2 text-sm font-bold transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-300",
        tone === "primary" ? "text-primary hover:bg-purple-100" : "text-slate-500 hover:bg-slate-100",
      )}
    >
      {children}
    </button>
  );
}

export function MyScholarshipsList({ studentId }: { studentId: string }) {
  const navigate = useNavigate();
  const { items, loading, error, actionError, reload, cancel, isBusy } = useApplications(studentId);
  const [editing, setEditing] = useState<Row | null>(null);
  // 탭·정렬은 주소(?status=&sort=)에 둔다 → 지원 준비 화면에 갔다가 뒤로 와도 그대로
  const [params, setParams] = useSearchParams();
  const tab: Tab = TAB_KEYS.includes(params.get("status") as Tab) ? (params.get("status") as Tab) : "all";
  const sort: Sort = params.get("sort") === "recent" ? "recent" : "deadline";
  const setParam = (key: "status" | "sort", value: string, fallback: string) => {
    const next = new URLSearchParams(params);
    if (value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const groups = useMemo(() => {
    const rows = items.filter((a): a is Row => a.item !== null);
    const by = (g: Exclude<Tab, "all">) => sortRows(rows.filter((r) => groupOf(r) === g), sort);
    return { ask: by("ask"), applying: by("applying"), awarded: by("awarded"), not_awarded: by("not_awarded"), total: rows.length, missing: items.length - rows.length };
  }, [items, sort]);
  const tabs: FilterTab<Tab>[] = TAB_KEYS.map((key) => ({
    key,
    label: TAB_LABELS[key],
    n: key === "all" ? groups.total : groups[key].length,
    active: TAB_UNDERLINE[key],
  }));
  const shown = (key: Exclude<Tab, "all">) => tab === "all" || tab === key;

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

  const grid = (rows: Row[], actionsOf: (row: Row) => ReactNode) => (
    <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
      {rows.map((row) => (
        <ListItemCard
          key={row.scholarship_id}
          item={row.item}
          deadline={nextDeadline(row.item)}
          detailHref={prepareHref(row.scholarship_id)}
          actionLabel="준비하기"
          footer={<CardActions>{actionsOf(row)}</CardActions>}
        />
      ))}
    </div>
  );

  const shownCount = tab === "all" ? groups.total : groups[tab].length;
  const sectionTitle = (id: string, key: Exclude<Tab, "all">, title: ReactNode) =>
    tab === "all" ? <SectionTitle id={id} count={groups[key].length} className="mb-3">{title}</SectionTitle> : null;

  return (
    <div>
      {actionError && !editing && (
        <p role="alert" className="mb-4 rounded-lg border border-ineligible-line bg-ineligible-soft px-4 py-2.5 text-sm text-ineligible">
          {actionError}
        </p>
      )}

      <section aria-label="나의 장학금 상태" className="mb-5 overflow-hidden rounded-2xl border border-purple-200 bg-page">
        <FilterTabs label="나의 장학금 상태" tabs={tabs} value={tab} onChange={(value) => setParam("status", value, "all")} />
      </section>

      <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p role="status" className={SECTION_TITLE}>
          {TAB_LABELS[tab] === "전체" ? "나의 장학금" : TAB_LABELS[tab]} <Count>{shownCount}건</Count>
        </p>
        <FilterSelect
          label="나의 장학금 정렬"
          value={sort}
          options={SORTS}
          onChange={(value) => setParam("sort", value, "deadline")}
          className="ml-auto rounded-md border-0 bg-transparent pl-0 font-medium [field-sizing:content] !bg-[position:right_0.125rem_center] !pr-5"
        />
      </div>

      {shownCount === 0 && (
        <p className="py-10 text-center text-sm text-slate-500">
          {tab === "ask" ? "지금 결과를 알려 주실 장학금이 없어요." : tab === "applying" ? "지금 준비 중인 장학금이 없어요. 관심 공고에서 「지원 준비 시작」을 눌러 보세요." : "해당하는 장학금이 없어요."}
        </p>
      )}

      <div className="space-y-8">
        {shown("ask") && groups.ask.length > 0 && (
          <section aria-labelledby="my-ask">
            {sectionTitle("my-ask", "ask", "결과를 알려 주세요")}
            {grid(groups.ask, (row) => (
              <>
                <span className="text-xs font-bold text-check">결과 발표 시기가 지났어요</span>
                <TextButton onClick={() => setEditing(row)}>결과 입력</TextButton>
              </>
            ))}
          </section>
        )}

        {shown("applying") && groups.applying.length > 0 && (
          <section aria-labelledby="my-applying">
            {sectionTitle("my-applying", "applying", "지원 준비 중")}
            {grid(groups.applying, (row) => (
              <>
                <TextButton tone="muted" disabled={isBusy(row.scholarship_id)} onClick={() => confirmCancel(row)}>지원 취소</TextButton>
                <TextButton onClick={() => setEditing(row)}>결과 입력</TextButton>
              </>
            ))}
          </section>
        )}

        {shown("awarded") && groups.awarded.length > 0 && (
          <section aria-labelledby="my-awarded">
            {sectionTitle("my-awarded", "awarded", APPLICATION_STATUS_LABELS.awarded)}
            {grid(groups.awarded, (row) => (
              <>
                <span className="text-sm font-bold text-eligible">
                  {APPLICATION_STATUS_LABELS.awarded}
                  {formatWon(row.amount) ? ` · ${formatWon(row.amount)}` : ""}
                </span>
                <TextButton tone="muted" onClick={() => setEditing(row)}>수정</TextButton>
              </>
            ))}
          </section>
        )}

        {shown("not_awarded") && groups.not_awarded.length > 0 && (
          <section aria-labelledby="my-not-awarded">
            {sectionTitle("my-not-awarded", "not_awarded", APPLICATION_STATUS_LABELS.not_awarded)}
            {grid(groups.not_awarded, (row) => (
              <>
                <span className="text-sm font-semibold text-slate-500">{APPLICATION_STATUS_LABELS.not_awarded}</span>
                <TextButton tone="muted" onClick={() => setEditing(row)}>수정</TextButton>
              </>
            ))}
          </section>
        )}
      </div>

      {groups.missing > 0 && (
        <p className="mt-6 text-xs text-slate-500">지원한 공고 중 {groups.missing}건은 장학팀이 확인 중이거나 내려간 공고라 보여 드리지 못했어요.</p>
      )}

      {editing && (
        <AwardResultDialog
          scholarshipId={editing.scholarship_id}
          scholarshipName={editing.item.name}
          current={{ status: editing.status ?? "applying", amount: editing.amount }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
