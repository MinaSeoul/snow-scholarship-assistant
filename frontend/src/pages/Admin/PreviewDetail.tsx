import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { adminApi, attachmentUrl, scholarshipApi, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { DETAIL_GRID, DetailHeader, Section } from "@/components/admin/PageParts";
import { formatStamp } from "@/lib/admin/format";
import { DdayBadge } from "@/components/common/DdayBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { EvidenceQuote } from "@/components/common/EvidenceQuote";
import { Loading } from "@/components/common/Loading";
import { ChangedBadge } from "@/components/common/ReviewFreshness";
import { AttachmentLinks, ExtraNotesSection } from "@/components/common/NoticeExtras";
import { PostAwardSection } from "@/components/common/PostAwardSection";
import { conditionText, CONDITION_TYPE_LABELS, ddayFor } from "@/lib/admin/preview";
import { errorMessage, fieldsFromScholarship, isVisibleToStudents, type AdminRecord } from "@/lib/admin/store";
import { formatMonthDay, safeUrl } from "@/lib/format";

const TYPE_ORDER = ["required", "exclude", "preferred"] as const;

export default function AdminPreviewDetailPage() {
  const { id = "" } = useParams();
  const [record, setRecord] = useState<AdminRecord | null>(null);
  const [s, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setRecord(null);
    setScholarship(null);
    try {
      const detail = await adminApi.get(id);
      setRecord(detail.record);
      // 학생에게 보이는 공고면 학생 API로 승인본을 불러온다 (숨긴 공고는 학생 API가 404)
      if (isVisibleToStudents(detail.record.state)) setScholarship(await scholarshipApi.get(id));
    } catch (e) {
      setError(errorMessage(e, "공고를 불러오지 못했어요."));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <PreviewLayout><EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} /></PreviewLayout>;
  if (!record) return <PreviewLayout><Loading label="공고를 불러오고 있어요." /></PreviewLayout>;

  if (!isVisibleToStudents(record.state)) {
    return (
      <PreviewLayout>
        <EmptyState title="장학팀이 이 공고를 다시 확인하고 있어요" description="학생에게는 이 안내가 보여요. 검수 대기열에서 공개하면 공고 내용이 나타나요." />
      </PreviewLayout>
    );
  }

  if (!s) return <PreviewLayout><Loading label="공고를 불러오고 있어요." /></PreviewLayout>;

  const f = fieldsFromScholarship(s);
  const deadlines = [
    { label: "교내 마감", value: f.deadline_school },
    { label: "재단 마감", value: f.deadline_foundation },
  ].flatMap((d) => {
    const dday = ddayFor(d.value);
    return dday ? [{ ...d, dday }] : [];
  });
  const sourceUrl = safeUrl((s.source_url ?? "").split(" | ")[0]?.trim());
  const submitUrl = safeUrl(f.submit_url);
  const conditions = (s.conditions ?? []).map((c, i) => ({ c, i }));

  return (
    <PreviewLayout>
      <DetailHeader
        backTo="/admin/preview"
        backLabel="장학 공고로"
        eyebrow="SCHOLARSHIP DETAIL"
        title={f.name}
        meta={
          <>
            <ChangedBadge changedAt={record.changed_at} />
            <span>장학팀 마지막 확인 <b className="font-semibold text-slate-700">{formatStamp(record.last_verified_at)}</b></span>
          </>
        }
        links={
          sourceUrl ? (
            <a href={sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-primary hover:underline">공고 원문 보기 <ExternalLink className="h-4 w-4" /></a>
          ) : null
        }
      />

      <AttachmentLinks scholarship={s} className="-mt-3 mb-6" />

      <div className={DETAIL_GRID}>
        <div className="space-y-5">
          <Section title="기본 정보">
            <dl className="text-wrap-ko grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs font-bold text-slate-500">기관 · 유형</dt><dd className="mt-1 font-semibold">{f.organization} · {s.category}</dd></div>
              <div><dt className="text-xs font-bold text-slate-500">선발 규모</dt><dd className="mt-1 font-semibold">{f.quota || "공고 확인 필요"}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs font-bold text-slate-500">지원 금액</dt><dd className="mt-1 font-semibold">{f.amount || "공고 확인 필요"}</dd></div>
              <div><dt className="text-xs font-bold text-slate-500">추천서</dt><dd className="mt-1 font-semibold">{s.application?.recommendation?.required ? `필요${s.application.recommendation.from ? ` · ${s.application.recommendation.from}` : ""}` : s.application?.recommendation?.required === false ? "필요 없음" : "공고 확인 필요"}</dd></div>
            </dl>
          </Section>

          {s.notice_text && (
            <Section title="공고 내용"><p className="text-wrap-ko whitespace-pre-line break-words text-sm leading-7 text-slate-700">{s.notice_text}</p></Section>
          )}

          <Section title="자격 조건">
            <div className="space-y-6">
              {TYPE_ORDER.map((type) => {
                const rows = conditions.filter(({ c }) => c.type === type);
                if (rows.length === 0) return null;
                return (
                  <div key={type}>
                    <h3 className="mb-2 text-sm font-bold text-slate-600">{CONDITION_TYPE_LABELS[type]} 조건 {rows.length}개</h3>
                    <ol className="space-y-4">
                      {rows.map(({ c, i }) => (
                        <li key={i} className="grid gap-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
                          <div>
                            <p className="text-wrap-ko font-bold text-slate-900">{conditionText(s, i, f)}</p>
                            {c.exception && <p className="mt-1 text-xs text-slate-500">예외: {c.exception}</p>}
                          </div>
                          <EvidenceQuote quote={c.evidence} file={c.file} page={c.page} href={attachmentUrl(s, c.file, c.page)} />
                        </li>
                      ))}
                    </ol>
                  </div>
                );
              })}
            </div>
          </Section>

          <ExtraNotesSection notes={s.extra_notes} variant="box" />

          <PostAwardSection scholarship={s} variant="box" />

          {(s.documents ?? []).length > 0 && (
            <Section title="제출 서류">
              <ul className="divide-y">
                {(s.documents ?? []).map((d) => (
                  <li key={d.name} className="flex items-center justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <span className="text-wrap-ko font-semibold">{d.name}</span>
                    <span className="shrink-0 text-xs text-slate-500">{d.required ? "필수" : "선택"}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-32 lg:self-start">
          <Section title="일정">
            <div className="space-y-3">
              {s.rolling && <div className="flex items-center gap-4"><DdayBadge rolling className="h-12 min-w-20" /><p className="font-bold">연중 수시 모집</p></div>}
              {deadlines.map((d) => (
                <div key={d.label} className="flex items-center gap-4">
                  <DdayBadge label={d.dday.label} deadline={d.dday.deadline} isClosed={d.dday.closed} className="h-12 min-w-20" />
                  <div><p className="font-bold">{d.label}</p><p className="text-xs text-slate-500">{d.dday.deadline}</p></div>
                </div>
              ))}
              {deadlines.length === 0 && !s.rolling && <p className="text-sm text-slate-500">마감일은 공고 원문을 확인해 주세요.</p>}
            </div>
            {(f.recruit_start || f.announce_at) && (
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
                {f.recruit_start && <div><dt className="text-xs font-bold text-slate-500">모집 시작</dt><dd className="mt-1 font-semibold">{formatMonthDay(f.recruit_start)}</dd></div>}
                {f.announce_at && <div><dt className="text-xs font-bold text-slate-500">결과 발표</dt><dd className="mt-1 font-semibold">{formatMonthDay(f.announce_at)}</dd></div>}
              </dl>
            )}
          </Section>

          {(submitUrl || f.contact_email || f.contact_phone) && (
            <Section title="제출처·문의처">
              <dl className="space-y-3 text-sm">
                {submitUrl && <div><dt className="text-xs font-bold text-slate-500">제출처</dt><dd className="mt-1"><a href={submitUrl} target="_blank" rel="noreferrer" className="break-all font-semibold text-primary hover:underline">{submitUrl}</a></dd></div>}
                {f.contact_email && <div><dt className="text-xs font-bold text-slate-500">제출·문의 이메일</dt><dd className="mt-1 font-semibold">{f.contact_email}</dd></div>}
                {f.contact_phone && <div><dt className="text-xs font-bold text-slate-500">문의 전화</dt><dd className="mt-1 font-semibold">{f.contact_phone}</dd></div>}
              </dl>
            </Section>
          )}

          <p className="text-wrap-ko text-xs leading-5 text-slate-500">공고가 바뀔 수 있으니 지원 전 원문을 꼭 확인해 주세요.</p>
        </aside>
      </div>
    </PreviewLayout>
  );
}
