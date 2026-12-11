import { useNavigate } from "react-router-dom";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { MyScholarshipsList } from "./MyScholarshipsList";

/** 나의 장학금 (/my): 지원하기로 한 장학금과 결과. 공고별 서류 체크리스트·지원서는 /prepare?scholarship_id= */
export default function MyScholarshipsPage() {
  const navigate = useNavigate();
  const { studentId } = useStudent();
  if (!studentId) return null;
  return (
    <Layout>
      <PageTitle
        eyebrow="MY APPLICATIONS"
        title="나의 장학금"
        description="지원하기로 한 장학금과 결과를 모아 보여 드려요. 카드를 누르면 서류 체크리스트와 지원서 작성으로 이어져요."
        action={<Button variant="outline" size="sm" onClick={() => navigate("/saved")}>관심 공고 보기</Button>}
      />
      <MyScholarshipsList studentId={studentId} />
    </Layout>
  );
}
