import { GraduationCap, LogOut, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { ProfileSections } from "@/components/common/profile/ProfileSections";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";

export default function ProfilePage() {
  const navigate = useNavigate(); const { student, isLoading, error, reloadStudent, clearStudent } = useStudent();
  // 로그인 정보만 지우고 본인 확인 체크(학생·공고별 저장)는 남겨서, 다시 로그인하면 이어서 볼 수 있게 한다
  const logout = () => { clearStudent(); navigate("/login", { replace: true }); };
  if (isLoading) return <Layout><Loading label="학생 프로필을 불러오고 있어요." /></Layout>;
  if (!student) return <Layout width="narrow"><EmptyState title="선택된 학생이 없습니다" description={error || "가상 포털에서 체험할 학생을 먼저 선택해 주세요."} actionLabel={error ? "다시 불러오기" : "학생 선택하기"} onAction={error ? () => void reloadStudent() : () => navigate("/login")} /></Layout>;
  return <Layout><header className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"><div><p className="eyebrow">MY SCHOLARSHIP PROFILE</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight">내 장학 프로필</h1><p className="mt-2 text-sm text-slate-500">장학금 자격 확인에 활용되는 학생 정보입니다.</p></div><Button variant="outline" onClick={logout}><LogOut className="h-4 w-4" />로그아웃</Button></header><div className="mb-6 flex flex-col gap-4 rounded-2xl bg-brand-deep p-5 text-white sm:flex-row sm:items-center"><div className="grid h-12 w-12 place-items-center rounded-xl bg-white/10"><GraduationCap /></div><div className="flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-extrabold">{student.display_name}</h2><span className="rounded-full bg-eligible-solid/15 px-2.5 py-1 text-[11px] font-bold text-eligible-line"><ShieldCheck className="mr-1 inline h-3 w-3" />가상 포털 연동됨</span></div><p className="mt-1 text-xs text-blue-100">{student.scenario_description}</p></div><span className="text-xs font-bold text-blue-200">{student.student_id} · DEMO ONLY</span></div><ProfileSections student={student} /></Layout>;
}
