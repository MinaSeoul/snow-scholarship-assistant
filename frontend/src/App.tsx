import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Loading } from "@/components/common/Loading";
import { Layout } from "@/components/common/Layout";
import { useStudent } from "@/hooks/useStudent";
import PortalLoginPage from "@/pages/PortalLogin";
import ProfilePage from "@/pages/Profile";
import ProfileImportPage from "@/pages/ProfileImport";
import ScholarshipDetailPage from "@/pages/ScholarshipDetail";
import ScholarshipListPage from "@/pages/ScholarshipList";
import TimingPage from "@/pages/Timing";
import SavedPage from "@/pages/Saved";
import CalendarPage from "@/pages/Calendar";
import AdminQueuePage from "@/pages/Admin/Queue";
import AdminRegisterPage from "@/pages/Admin/Register";
import AdminEditPage from "@/pages/Admin/Edit";
import AdminProfilePage from "@/pages/Admin/Profile";
import AdminPreviewListPage from "@/pages/Admin/PreviewList";
import AdminPreviewCalendarPage from "@/pages/Admin/PreviewCalendar";
import AdminPreviewDetailPage from "@/pages/Admin/PreviewDetail";
import { useAdminSession } from "@/lib/admin/session";
import ChatPage from "@/pages/Chat";
import PreparePage from "@/pages/Prepare";
import PrepareWritePage from "@/pages/PrepareWrite";
import MyScholarshipsPage from "@/pages/MyScholarships";

function ProtectedRoutes() {
  const { studentId, isLoading } = useStudent();
  if (isLoading) return <Layout><Loading label="가상 포털 연결 상태를 확인하고 있어요." /></Layout>;
  return studentId ? <Outlet /> : <Navigate to="/login" replace />;
}

function AdminRoutes() {
  const { isAdmin } = useAdminSession();
  return isAdmin ? <Outlet /> : <Navigate to="/login?role=admin" replace />;
}

export default function App() {
  return <Routes><Route path="/login" element={<PortalLoginPage />} /><Route element={<ProtectedRoutes />}><Route path="/profile" element={<ProfilePage />} /><Route path="/profile/import" element={<ProfileImportPage />} /><Route path="/scholarships" element={<ScholarshipListPage />} /><Route path="/scholarships/:id" element={<ScholarshipDetailPage />} /><Route path="/saved" element={<SavedPage />} /><Route path="/calendar" element={<CalendarPage />} /><Route path="/chat" element={<ChatPage />} /><Route path="/my" element={<MyScholarshipsPage />} /><Route path="/prepare" element={<PreparePage />} /><Route path="/prepare/write" element={<PrepareWritePage />} /><Route path="/feedback" element={<Navigate to="/my" replace />} /><Route path="/timing" element={<TimingPage />} /></Route><Route element={<AdminRoutes />}><Route path="/admin" element={<AdminQueuePage />} /><Route path="/admin/profile" element={<AdminProfilePage />} /><Route path="/admin/register" element={<AdminRegisterPage />} /><Route path="/admin/scholarships/:id" element={<AdminEditPage />} /><Route path="/admin/preview" element={<AdminPreviewListPage />} /><Route path="/admin/preview/calendar" element={<AdminPreviewCalendarPage />} /><Route path="/admin/preview/:id" element={<AdminPreviewDetailPage />} /></Route><Route path="/" element={<Navigate to="/scholarships" replace />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
}
