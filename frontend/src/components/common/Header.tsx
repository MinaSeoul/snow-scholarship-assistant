import { UserRound } from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { viewHref, type ViewGroup } from "@/lib/viewPreference";
import { useStudent } from "@/hooks/useStudent";
import { cn } from "@/lib/utils";

const navigation: { to: string; label: string; group?: ViewGroup }[] = [
  { to: "/scholarships", label: "내 맞춤 장학금", group: "scholarships" },
  { to: "/timing", label: "이맘때 공고", group: "timing" },
  { to: "/saved", label: "관심 공고", group: "saved" },
  { to: "/my", label: "나의 장학금" },
  { to: "/chat", label: "AI 자격 진단" },
];

function isActive(to: string, pathname: string, search: string): boolean {
  const savedCalendar = pathname === "/calendar" && new URLSearchParams(search).get("scope") === "saved";
  if (to === "/scholarships") return pathname.startsWith("/scholarships") || (pathname === "/calendar" && !savedCalendar);
  if (to === "/saved") return pathname === "/saved" || savedCalendar;
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function Header() {
  const { student, studentId } = useStudent();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const links = navigation.map((item) => ({ ...item, href: item.group ? viewHref(item.group) : item.to, active: isActive(item.to, pathname, search) }));

  return (
    <header className="sticky top-0 z-30 border-b bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-[1180px] items-center gap-5 px-4 sm:px-6">
        <NavLink to={studentId ? "/profile" : "/login"} aria-label="내 장학 프로필" title="내 장학 프로필" className="flex shrink-0 items-center">
          <img src="/brand/snow-logo-horizontal.svg" alt="SSA SNOW Scholarship Assistant" className="h-11 w-auto object-contain" />
        </NavLink>
        <nav className="hidden h-full items-center md:flex">
          {links.map((item) => (
            <Link key={item.to} to={item.href} aria-current={item.active ? "page" : undefined} className={cn("flex h-full w-24 items-center justify-center whitespace-nowrap border-b-2 text-sm font-semibold", item.active ? "border-brand font-bold text-brand" : "border-transparent text-ink-sub hover:text-ink")}>{item.label}</Link>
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
        {links.map((item) => (
          <Link key={item.to} to={item.href} aria-current={item.active ? "page" : undefined} className={cn("w-24 shrink-0 whitespace-nowrap border-b-2 py-2.5 text-center text-sm font-semibold", item.active ? "border-brand font-bold text-brand" : "border-transparent text-ink-sub")}>{item.label}</Link>
        ))}
      </nav>
    </header>
  );
}
