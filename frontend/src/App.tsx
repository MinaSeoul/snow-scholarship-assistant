import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Loading } from "@/components/common/Loading";
import { Layout } from "@/components/common/Layout";
import { useStudent } from "@/hooks/useStudent";
import PortalLoginPage from "@/pages/PortalLogin";
import ProfilePage from "@/pages/Profile";
import PlaceholderPage from "@/pages/PlaceholderPage";

function ProtectedRoutes() {
  const { studentId, isLoading } = useStudent();
  if (isLoading) return <Layout><Loading label="가상 포털 연결 상태를 확인하고 있어요." /></Layout>;
  return studentId ? <Outlet /> : <Navigate to="/login" replace />;
}

export default function App() {
  return <Routes><Route path="/login" element={<PortalLoginPage />} /><Route element={<ProtectedRoutes />}><Route path="/profile" element={<ProfilePage />} /><Route path="/scholarships" element={<PlaceholderPage title="내 맞춤 장학 리스트" description="선택한 가상 학생을 기준으로 지원 가능한 장학금을 확인합니다." />} /><Route path="/scholarships/:id" element={<PlaceholderPage title="장학금 상세" description="판정 근거와 마감 일정, 준비 서류를 확인합니다." />} /><Route path="/chat" element={<PlaceholderPage title="AI 자격 진단" description="공고 조항과 판정 결과를 바탕으로 궁금한 점을 질문합니다." />} /><Route path="/feedback" element={<PlaceholderPage title="지원서 피드백" description="장학 취지와 평가 요소를 기준으로 지원서를 점검합니다." />} /><Route path="/timing" element={<PlaceholderPage title="예년 공고 시기" description="이전 모집 이력을 바탕으로 다음 공고 시기를 준비합니다." />} /></Route><Route path="/" element={<Navigate to="/scholarships" replace />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
}
