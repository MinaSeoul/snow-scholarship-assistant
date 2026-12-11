import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ApiError,
  scholarshipApi,
  type DdayResult,
  type DocumentsResult,
  type JudgeResult,
  type ScholarshipDetail,
} from "@/api/client";
import { ChatLauncher } from "@/components/chat/ChatLauncher";
import { AlertToggle } from "@/components/common/AlertToggle";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { ExtraNotesSection } from "@/components/common/NoticeExtras";
import { PageTitle } from "@/components/common/PageTitle";
import { PostAwardSection } from "@/components/common/PostAwardSection";
import { ScrapButton } from "@/components/common/ScrapButton";
import type { CheckValue } from "@/components/common/CheckButtons";
import { useStudent } from "@/hooks/useStudent";
import { refreshStudentList } from "@/lib/notifications";
import { ConditionsSection } from "./ConditionsSection";
import { DocumentsSection } from "./DocumentsSection";
import { FormsSection } from "./FormsSection";
import { SummaryAside } from "./SummaryAside";

export default function ScholarshipDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { studentId } = useStudent();
  const [judge, setJudge] = useState<JudgeResult | null>(null);
  const [dday, setDday] = useState<DdayResult | null>(null);
  const [documents, setDocuments] = useState<DocumentsResult | null>(null);
  const [scholarship, setScholarship] = useState<ScholarshipDetail | null>(null);
  const [documentsFailed, setDocumentsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 서버가 404: 없는 공고이거나 장학팀이 숨긴(미검수·확인 필요) 공고 */
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  /** 「AI 자격 진단」 패널: 페이지를 옮기지 않고 이 화면 위에서 상담 (멘토링 피드백: 화면 단절) */
  const [chatOpen, setChatOpen] = useState(false);

  const load = useCallback(async () => {
    if (!studentId || !id) return;
    setLoading(true);
    setError(null);
    setHidden(false);
    try {
      // 서류 정보가 실패해도 판정과 마감은 보여 준다.
      const documentsRequest = scholarshipApi.documents(id).then(
        (value) => ({ value, failed: false }),
        () => ({ value: null, failed: true }),
      );
      const [j, d, docs, scholarshipDetail] = await Promise.all([scholarshipApi.judge(studentId, id), scholarshipApi.dday(id), documentsRequest, scholarshipApi.get(id)]);
      setJudge(j);
      setDday(d);
      setDocuments(docs.value);
      setDocumentsFailed(docs.failed);
      setScholarship(scholarshipDetail);
    } catch (e) {
      setJudge(null);
      setDday(null);
      setDocuments(null);
      setScholarship(null);
      setHidden(e instanceof ApiError && e.status === 404);
      setError(e instanceof ApiError ? e.message : "장학금 정보를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [studentId, id]);

  useEffect(() => {
    void load();
    setChatOpen(false);
  }, [load]);

  // 직접 확인 조건을 학생이 원문을 보고 확인 → 서버에 저장하고 다시 판정한 결과로 바꾼다
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const saveCheck = useCallback(
    async (key: string, value: CheckValue | null) => {
      if (!studentId || !id) return;
      setBusyKey(key);
      setCheckError(null);
      try {
        setJudge(await scholarshipApi.setCheck(studentId, id, key, value));
        refreshStudentList(studentId);
      } catch (e) {
        setCheckError(e instanceof ApiError ? e.message : "확인 결과를 저장하지 못했어요. 다시 시도해 주세요.");
      } finally {
        setBusyKey(null);
      }
    },
    [studentId, id],
  );

  const back = (
    <Link to="/scholarships" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
      <ArrowLeft className="h-4 w-4" />
      맞춤 리스트로
    </Link>
  );

  if (loading) return <Layout>{back}<Loading label="판정 결과를 불러오고 있어요." /></Layout>;
  if (hidden) {
    return (
      <Layout>
        {back}
        <EmptyState
          title="지금은 볼 수 없는 공고예요"
          description="장학팀이 공고 내용을 다시 확인하고 있거나 내려간 공고예요. 확인이 끝나면 다시 나타나요."
        />
      </Layout>
    );
  }
  if (error || !judge || !dday || !scholarship) {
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

  const subtitle = [scholarship.organization, scholarship.source === "internal" ? "교내" : "교외", scholarship.category && `${scholarship.category} 장학금`]
    .filter(Boolean)
    .join(" · ");
  const prepare = () => navigate(`/prepare?scholarship_id=${encodeURIComponent(judge.scholarship_id)}`);

  return (
    <Layout>
      {back}
      <PageTitle
        eyebrow="SCHOLARSHIP DETAIL"
        title={judge.scholarship_name ?? judge.scholarship_id}
        description={subtitle || undefined}
        action={
          <>
            <AlertToggle scholarshipId={judge.scholarship_id} />
            <ScrapButton scholarshipId={judge.scholarship_id} scholarshipName={judge.scholarship_name ?? undefined} />
          </>
        }
      />

      {/* 시안 A안: 왼쪽 본문, 오른쪽 장학금 요약(데스크톱에서 따라옴). 모바일은 요약이 위로 */}
      <div className="flex flex-col gap-8 lg:flex-row-reverse lg:items-start">
        <SummaryAside scholarship={scholarship} dday={dday} onAsk={() => setChatOpen(true)} onPrepare={prepare} />

        <div className="min-w-0 flex-1">
          <ConditionsSection judge={judge} scholarship={scholarship} busyKey={busyKey} onCheck={(key, value) => void saveCheck(key, value)} />
          {checkError && <p role="alert" className="-mt-6 mb-6 text-sm font-semibold text-ineligible">{checkError}</p>}

          <ExtraNotesSection notes={scholarship.extra_notes} />

          <DocumentsSection documents={documentsFailed ? null : documents} />

          <FormsSection scholarship={scholarship} />

          <PostAwardSection scholarship={scholarship} />

          {scholarship.notice_text && (
            <DetailSection title="공고 내용">
              <DetailCard><p className="text-wrap-ko whitespace-pre-line break-words p-4 text-sm leading-7 text-slate-700 sm:px-5">{scholarship.notice_text}</p></DetailCard>
            </DetailSection>
          )}

          <Link to="/scholarships" className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-slate-600 hover:text-slate-900">
            <ArrowLeft className="h-4 w-4" aria-hidden />맞춤 리스트로
          </Link>
        </div>
      </div>

      {/* 공고·학생이 바뀌면 대화를 새로 시작. 패널은 요약 카드의 「AI 자격 진단」으로 연다 */}
      <ChatLauncher
        key={`${studentId ?? ""}|${judge.scholarship_id}`}
        studentId={studentId}
        entry="scholarship"
        scholarship={{ id: judge.scholarship_id, name: judge.scholarship_name ?? judge.scholarship_id }}
        open={chatOpen}
        onOpenChange={setChatOpen}
        showButton={false}
      />
    </Layout>
  );
}
