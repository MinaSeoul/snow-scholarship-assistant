import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { adminApi, scholarshipApi, type DdayResult, type DocumentsResult, type ScholarshipDetail } from "@/api/client";
import { PreviewLayout } from "@/components/admin/PreviewLayout";
import { EmptyState } from "@/components/common/EmptyState";
import { Loading } from "@/components/common/Loading";
import { PageTitle } from "@/components/common/PageTitle";
import { errorMessage, isVisibleToStudents, type AdminRecord } from "@/lib/admin/store";
import { CommonConditions } from "@/pages/ScholarshipDetail/CommonConditions";
import { DetailBody, scholarshipSubtitle } from "@/pages/ScholarshipDetail/DetailBody";
import { SummaryAside } from "@/pages/ScholarshipDetail/SummaryAside";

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

  return (
    <PreviewLayout>
      <PageTitle
        back={{ to: "/admin/preview", label: "장학 공고로" }}
        eyebrow="SCHOLARSHIP DETAIL"
        title={s.name}
        description={scholarshipSubtitle(s)}
      />

      <div className="flex flex-col gap-8 lg:flex-row-reverse lg:items-start lg:gap-6">
        <SummaryAside scholarship={s} dday={dday} />

        <div className="min-w-0 flex-1">
          <CommonConditions scholarship={s} />

          <DetailBody scholarship={s} documents={documents} />

          <Link to="/admin/preview" className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4" aria-hidden />장학 공고로
          </Link>
        </div>
      </div>
    </PreviewLayout>
  );
}
