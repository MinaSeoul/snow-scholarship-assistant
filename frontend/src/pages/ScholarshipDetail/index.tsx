import { ArrowLeft, CheckCircle2, CircleAlert, CircleX, FileText, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, scholarshipApi, type ConditionReason, type DdayResult, type JudgeResult } from "@/api/client";
import { DdayBadge } from "@/components/common/DdayBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { FIELD_LABELS, type ScholarshipStatus } from "@/lib/constants";
import { formatDeadline } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useStudent } from "@/hooks/useStudent";

const STATUS_MESSAGES: Record<ScholarshipStatus, string> = {
  eligible: "확인된 조건을 기준으로 모든 자격 조건을 충족해요.",
  needs_check: "아직 확인하지 못한 정보가 있어요. 아래 항목을 확인해 주세요.",
  ineligible: "충족하지 못한 조건이 있어요. 아래에서 이유를 확인해 주세요.",
};

const RESULT_STYLES = {
  met: { label: "충족", icon: CheckCircle2, box: "border-emerald-200 bg-emerald-50/50", text: "text-emerald-700", hint: null },
  unmet: { label: "미충족", icon: CircleX, box: "border-rose-200 bg-rose-50/50", text: "text-rose-700", hint: null },
  missing: {
    label: "정보 필요", icon: CircleAlert, box: "border-amber-200 bg-amber-50/50", text: "text-amber-700",
    hint: "내 정보를 입력하면 정확히 확인할 수 있어요.",
  },
  manual: {
    label: "직접 확인", icon: CircleAlert, box: "border-amber-200 bg-amber-50/50", text: "text-amber-700",
    hint: "공고 원문을 직접 확인해 주세요.",
  },
} as const;

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "정보 없음";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

function ConditionRow({ condition }: { condition: ConditionReason }) {
  const style = RESULT_STYLES[condition.result];
  const Icon = style.icon;
  return (
    <li className={cn("rounded-xl border p-4", style.box)}>
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={cn("h-5 w-5", style.text)} />
        <h3 className="font-bold text-slate-900">{condition.label}</h3>
        <span className={cn("rounded-full bg-white px-2 py-0.5 text-xs font-bold", style.text)}>{style.label}</span>
        {condition.type === "preferred" && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-500">우대</span>}
        {condition.type === "exclude" && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-500">제외 조건</span>}
      </div>
      <p className="mt-2 text-sm text-slate-700">{condition.message}</p>
      {style.hint && <p className={cn("mt-1 text-xs font-semibold", style.text)}>{style.hint}</p>}
      <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
        <div className="flex gap-1">
          <dt className="font-semibold">공고 기준</dt>
          <dd>{formatValue(condition.required)}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="font-semibold">내 정보</dt>
          <dd>{formatValue(condition.actual)}</dd>
        </div>
      </dl>
      {condition.evidence && (
        <div className="mt-3">
          <EvidenceQuote quote={condition.evidence.quote} source={condition.evidence.source_id} page={condition.evidence.page} />
        </div>
      )}
    </li>
  );
}

function DeadlineCard({ title, info }: { title: string; info: DdayResult["school"] }) {
  return (
    <div className="surface flex items-center gap-4 p-4">
      <DdayBadge label={info?.label} deadline={info?.deadline} isClosed={info?.closed} className="h-12 min-w-20" />
      <div>
        <p className="text-sm font-bold text-slate-900">{title}</p>
        <p className="text-xs text-slate-500">{info ? formatDeadline(info.deadline) : "마감 정보가 없어요."}</p>
      </div>
    </div>
  );
}

export default function ScholarshipDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const [judge, setJudge] = useState<JudgeResult | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!studentId || !id) return;
    setLoading(true);
    setError(null);
    try {
      const [j, d] = await Promise.all([scholarshipApi.judge(studentId, id), scholarshipApi.dday(id)]);
      setJudge(j);
      setDday(d);
    } catch (e) {
      setJudge(null);
      setDday(null);
      setError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [studentId, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const back = (
    <Link to="/scholarships" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
      <ArrowLeft className="h-4 w-4" />
      맞춤 리스트로
    </Link>
  );

  if (loading) return <Layout>{back}<Loading label="판정 결과를 불러오고 있어요." /></Layout>;
  if (error || !judge || !dday) {
    return (
      <Layout>
        {back}
        <EmptyState
          title="장학금 정보를 불러오지 못했어요"
          description={error ?? "잠시 후 다시 시도해 주세요."}
          actionLabel="다시 불러오기"
          onAction={() => void load()}
        />
      </Layout>
    );
  }

  const status = judge.status as ScholarshipStatus;
  return (
    <Layout width="narrow">
      {back}
      <header className="mb-6">
        <p className="eyebrow">SCHOLARSHIP DETAIL</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">{judge.scholarship_name ?? judge.scholarship_id}</h1>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <StatusBadge status={status} className="text-sm" />
          <span className="text-sm text-slate-600">{STATUS_MESSAGES[status]}</span>
        </div>
      </header>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-extrabold">마감 일정</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <DeadlineCard title="교내 마감" info={dday.school} />
          <DeadlineCard title="재단 마감" info={dday.foundation} />
        </div>
      </section>

      <section className="mb-8">
        <div className="mb-3 flex items-end justify-between gap-3">
          <h2 className="text-lg font-extrabold">자격 조건 판정</h2>
          <span className="text-xs text-slate-500">
            {judge.summary.total}개 중 {judge.summary.met}개 충족
            {judge.summary.missing > 0 && ` · ${judge.summary.missing}개 정보 필요`}
            {judge.summary.manual > 0 && ` · ${judge.summary.manual}개 직접 확인`}
            {judge.summary.unmet > 0 && ` · ${judge.summary.unmet}개 미충족`}
          </span>
        </div>
        <ul className="grid gap-3">
          {(judge.reasons ?? []).map((condition) => (
            <ConditionRow key={`${condition.field}-${condition.label}`} condition={condition} />
          ))}
        </ul>
        {(judge.missing_fields ?? []).length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            입력이 필요한 정보: {(judge.missing_fields ?? []).map((f) => FIELD_LABELS[f] ?? f).join(", ")}
          </p>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-extrabold">제출 서류</h2>
        <div className="surface flex items-start gap-3 p-4 text-sm text-slate-600">
          <FileText className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
          <p>제출 서류와 발급처 안내는 공고 원문을 분석한 뒤 이곳에 표시돼요. 지금은 공고 원문에서 직접 확인해 주세요.</p>
        </div>
      </section>

      <div className="flex flex-wrap gap-3">
        <Button onClick={() => navigate(`/chat?scholarship_id=${encodeURIComponent(judge.scholarship_id)}`)}>
          <MessageCircle className="h-4 w-4" />
          AI에게 자세히 묻기
        </Button>
        <Button variant="outline" onClick={() => navigate("/scholarships")}>
          리스트로 돌아가기
        </Button>
      </div>

      <p className="mt-6 text-xs text-slate-400">
        자격 판정은 공고 조건과 가상 포털 정보를 코드로 비교한 결과이며, 지원 전 공고 원문을 꼭 확인해 주세요.
      </p>
    </Layout>
  );
}
