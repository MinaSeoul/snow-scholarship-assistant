import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError, scholarshipApi, type ScholarshipListItem } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { LastYearSection } from "@/components/common/LastYearSection";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { PageTitle } from "@/components/common/PageTitle";
import { ViewToggle } from "@/components/common/ViewToggle";
import { useStudent } from "@/hooks/useStudent";
import { kstToday } from "@/lib/calendar";
import { windowLabel } from "@/lib/history";

export default function TimingPage() {
  const { studentId } = useStudent();
  const [searchParams] = useSearchParams();
  const view = searchParams.get("view") === "calendar" ? "calendar" : "list";
  const [items, setItems] = useState<ScholarshipListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!studentId) return;
    setItems(null);
    setError(null);
    try {
      setItems((await scholarshipApi.list(studentId)).items);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "공고를 불러오지 못했습니다.");
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Layout>
      <PageTitle
        eyebrow="LAST YEAR"
        title="작년 이맘때 열렸던 공고"
        description={`${windowLabel(kstToday())} 사이에 열렸던 공고예요. 올해 일정에 참고하세요.`}
        action={<ViewToggle current={view} group="timing" />}
      />
      {!items && !error && <Loading label="공고를 불러오고 있어요." />}
      {error && <EmptyState title="공고를 불러오지 못했어요" description={error} actionLabel="다시 불러오기" onAction={() => void load()} />}
      {items && studentId && <LastYearSection items={items} studentId={studentId} view={view} />}
    </Layout>
  );
}
