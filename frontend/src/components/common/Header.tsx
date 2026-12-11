import { UserRound } from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { NavLink, useNavigate } from "react-router-dom";
import { useStudent } from "@/hooks/useStudent";
import { cn } from "@/lib/utils";

const navigation = [
  { to: "/scholarships", label: "내 맞춤 리스트" },
  { to: "/saved", label: "관심 공고" },
  { to: "/prepare", label: "나의 장학금" },
  { to: "/timing", label: "이맘때 공고" },
  { to: "/chat", label: "AI 자격 진단" },
];

export function Header() {
  const { student, studentId } = useStudent();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 border-b bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1180px] items-center gap-5 px-4 sm:px-6">
        <NavLink to={studentId ? "/profile" : "/login"} aria-label="내 장학 프로필" title="내 장학 프로필" className="flex shrink-0 items-center">
          <img src="/brand/snow-logo-horizontal.svg" alt="SSA SNOW Scholarship Assistant" className="h-11 w-auto object-contain" />
        </NavLink>
        <nav className="hidden h-full items-center md:flex">
          {navigation.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => cn("flex h-full w-24 items-center justify-center whitespace-nowrap border-b-2 text-sm font-semibold", isActive ? "border-brand font-bold text-brand" : "border-transparent text-ink-sub hover:text-ink")}>{item.label}</NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2.5">
          <NotificationBell />
          <button type="button" aria-label={student ? `${student.display_name} 프로필` : "학생 선택"} onClick={() => navigate(student ? "/profile" : "/login")} className="flex h-9 items-center gap-1.5 rounded-full px-2 hover:bg-purple-50 text-xs font-semibold">
            <UserRound aria-hidden strokeWidth={1.8} className="h-[22px] w-[22px] text-primary" />
            <span className="hidden sm:inline">{student?.display_name || "학생 선택"}</span>
          </button>
        </div>
      </div>
      {/* 모바일: 메뉴를 헤더 아래 한 줄로 */}
      <nav className="flex gap-1 overflow-x-auto border-t px-4 md:hidden" aria-label="주요 메뉴">
        {navigation.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => cn("w-24 shrink-0 whitespace-nowrap border-b-2 py-2.5 text-center text-sm font-semibold", isActive ? "border-brand font-bold text-brand" : "border-transparent text-ink-sub")}>{item.label}</NavLink>
        ))}
      </nav>
    </header>
  );
}
