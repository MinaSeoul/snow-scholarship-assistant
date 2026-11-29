import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Loading } from "@/components/common/Loading";
import { Layout } from "@/components/common/Layout";
import { useStudent } from "@/hooks/useStudent";
import PortalLoginPage from "@/pages/PortalLogin";
import ProfilePage from "@/pages/Profile";
import ScholarshipDetailPage from "@/pages/ScholarshipDetail";
import ScholarshipListPage from "@/pages/ScholarshipList";
import PlaceholderPage from "@/pages/PlaceholderPage";
import ChatPage from "@/pages/Chat";
import PreparePage from "@/pages/Prepare";
import PrepareWritePage from "@/pages/PrepareWrite";

function ProtectedRoutes() {
  const { studentId, isLoading } = useStudent();
  if (isLoading) return <Layout><Loading label="가상 포털 연결 상태를 확인하고 있어요." /></Layout>;
  return studentId ? <Outlet /> : <Navigate to="/login" replace />;
}

export default function App() {
  return <Routes><Route path="/login" element={<PortalLoginPage />} /><Route element={<ProtectedRoutes />}><Route path="/profile" element={<ProfilePage />} /><Route path="/scholarships" element={<ScholarshipListPage />} /><Route path="/scholarships/:id" element={<ScholarshipDetailPage />} /><Route path="/chat" element={<ChatPage />} /><Route path="/prepare" element={<PreparePage />} /><Route path="/prepare/write" element={<PrepareWritePage />} /><Route path="/feedback" element={<Navigate to="/prepare" replace />} /><Route path="/timing" element={<PlaceholderPage title="예년 공고 시기" description="이전 모집 이력을 바탕으로 다음 공고 시기를 준비합니다." />} /></Route><Route path="/" element={<Navigate to="/scholarships" replace />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
}
