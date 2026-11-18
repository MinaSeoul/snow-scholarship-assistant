import { Bell, ChevronDown, GraduationCap, Link2 } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useStudent } from "@/hooks/useStudent";
import { cn } from "@/lib/utils";

const navigation = [
  { to: "/scholarships", label: "내 맞춤 리스트" },
  { to: "/chat", label: "AI 자격 진단" },
  { to: "/feedback", label: "지원 준비" },
  { to: "/timing", label: "지원 관리" },
];

export function Header() {
  const { student, studentId } = useStudent();
  const navigate = useNavigate();
  return <header className="sticky top-0 z-30 border-b bg-white/95 backdrop-blur"><div className="mx-auto flex h-16 max-w-[1180px] items-center gap-5 px-4 sm:px-6"><NavLink to={studentId ? "/scholarships" : "/login"} className="flex shrink-0 items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-[#13264b] text-white"><GraduationCap className="h-5 w-5" /></span><span><strong className="block text-sm leading-4">SSA</strong><small className="hidden text-[10px] font-semibold text-slate-400 sm:block">SNOW SCHOLARSHIP ASSISTANT</small></span></NavLink><nav className="hidden h-full items-center gap-1 md:flex">{navigation.map((item) => <NavLink key={item.to} to={item.to} className={({ isActive }) => cn("flex h-full items-center border-b-2 px-3 text-sm font-semibold", isActive ? "border-primary text-primary" : "border-transparent text-slate-500 hover:text-slate-900")}>{item.label}</NavLink>)}</nav><div className="ml-auto flex items-center gap-2">{studentId && <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 sm:flex"><Link2 className="h-3.5 w-3.5" />가상 포털 연동됨</span>}<button className="grid h-9 w-9 place-items-center rounded-full border text-slate-500" aria-label="알림"><Bell className="h-4 w-4" /></button><button onClick={() => navigate(student ? "/profile" : "/login")} className="flex items-center gap-2 rounded-full border bg-white py-1.5 pl-2 pr-3 text-xs font-semibold"><span className="grid h-6 w-6 place-items-center rounded-full bg-slate-100 text-[10px]">{student?.display_name.slice(-1) || "?"}</span><span className="hidden sm:inline">{student?.display_name || "학생 선택"}</span><ChevronDown className="h-3 w-3 text-slate-400" /></button></div></div></header>;
}
