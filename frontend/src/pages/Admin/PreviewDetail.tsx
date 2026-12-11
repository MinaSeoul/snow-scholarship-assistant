import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { adminApi, attachmentUrl, scholarshipApi, type DdayResult, type DocumentsResult, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { DetailCard, DetailRow, DetailSection, Quote, SourceLink } from "@/components/common/DetailParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { ChangedBadge } from "@/components/common/ReviewFreshness";
import { ExtraNotesSection } from "@/components/common/NoticeExtras";
import { PageTitle } from "@/components/common/PageTitle";
import { PostAwardSection } from "@/components/common/PostAwardSection";
import { conditionText, CONDITION_TYPE_LABELS } from "@/lib/admin/preview";
import { errorMessage, fieldsFromScholarship, isVisibleToStudents, type AdminRecord } from "@/lib/admin/store";
import { DocumentsSection } from "@/pages/ScholarshipDetail/DocumentsSection";
import { FormsSection } from "@/pages/ScholarshipDetail/FormsSection";
import { SummaryCard } from "@/pages/ScholarshipDetail/SummaryCard";

const TYPE_ORDER = ["required", "exclude", "preferred"] as const;

export default function AdminPreviewDetailPage() {
  const { id = "" } = useParams();
  const [record, setRecord] = useState<AdminRecord | null>(null);
  const [s, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [documents, setDocuments] = useState<DocumentsResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setRecord(null);
    setScholarship(null);
    setDday(null);
    setDocuments(null);
    try {
      const detail = await adminApi.get(id);
      setRecord(detail.record);
      // 학생에게 보이는 공고면 학생 API로 승인본을 불러온다 (숨긴 공고는 학생 API가 404)
      if (isVisibleToStudents(detail.record.state)) {
        const [scholarship, deadline, docs] = await Promise.all([scholarshipApi.get(id), scholarshipApi.dday(id), scholarshipApi.documents(id).catch(() => null)]);
        setScholarship(scholarship);
        setDday(deadline);
        setDocuments(docs);
      }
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

  if (!s || !dday) return <PreviewLayout><Loading label="공고를 불러오고 있어요." /></PreviewLayout>;

  const f = fieldsFromScholarship(s);
  const conditions = (s.conditions ?? []).map((c, i) => ({ c, i }));
  const rows = TYPE_ORDER.flatMap((type) => conditions.filter(({ c }) => c.type === type));

  return (
    <PreviewLayout>
      <PageTitle
        back={{ to: "/admin/preview", label: "장학 공고로" }}
        eyebrow="SCHOLARSHIP DETAIL"
        title={f.name}
        action={<ChangedBadge changedAt={record.changed_at} />}
      />

      <SummaryCard scholarship={s} dday={dday} />

      {s.notice_text && (
        <DetailSection title="공고 내용">
          <DetailCard><p className="text-wrap-ko whitespace-pre-line break-words p-4 text-sm leading-7 text-slate-700 sm:px-5">{s.notice_text}</p></DetailCard>
        </DetailSection>
      )}

      <DetailSection title="자격 조건">
        {rows.length > 0 ? (
          <DetailCard>
            <ul className="divide-y divide-slate-100">
              {rows.map(({ c, i }) => {
                const text = conditionText(s, i, f);
                return (
                  <DetailRow
                    key={i}
                    label={CONDITION_TYPE_LABELS[c.type]}
                    labelClassName={c.type === "required" ? "font-bold text-primary" : undefined}
                    side={<SourceLink file={c.file} page={c.page} href={attachmentUrl(s, c.file, c.page)} />}
                  >
                    <p className="text-wrap-ko font-bold leading-6 text-slate-900">{text}</p>
                    {c.evidence !== text && <Quote text={c.evidence} />}
                    {c.exception && <p className="text-wrap-ko mt-1 text-xs leading-5 text-slate-500">예외: {c.exception}</p>}
                  </DetailRow>
                );
              })}
            </ul>
          </DetailCard>
        ) : (
          <DetailCard className="p-4 text-sm text-slate-600 sm:px-5">등록된 자격 조건이 없어요. 공고 원문을 확인해 주세요.</DetailCard>
        )}
      </DetailSection>

      <ExtraNotesSection notes={s.extra_notes} />

      <PostAwardSection scholarship={s} />

      <DocumentsSection documents={documents} />

      <FormsSection scholarship={s} />
    </PreviewLayout>
  );
}
