import type { ReactNode } from "react";
import { LogOut } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAdminSession } from "@/lib/admin/session";
import { cn } from "@/lib/utils";
import { viewHref } from "@/lib/viewPreference";
import { PAGE_CONTAINER } from "./PageParts";
import { ViewSwitch } from "./ViewSwitch";

type View = "admin" | "student";

const NAV: Record<View, { to: string; label: string }> = {
  admin: { to: "/admin", label: "공고 검수" },
  student: { to: "/admin/preview", label: "장학 공고" },
};

export function AdminShell({ view, children }: { view: View; children: ReactNode }) {
  const { leaveAdmin } = useAdminSession();
  const navigate = useNavigate();
  const nav = NAV[view];

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b bg-white/95 backdrop-blur">
        <div className={`${PAGE_CONTAINER} flex h-16 items-center gap-5`}>
          <NavLink to="/admin/profile" aria-label="관리자 프로필" title="관리자 프로필" className="flex shrink-0 items-center gap-2">
            <img src="/brand/snow-logo-horizontal.svg" alt="SSA SNOW Scholarship Assistant" className="h-11 w-auto object-contain" />
            <span className="hidden w-14 rounded-md bg-brand-deep py-0.5 text-center text-[11px] font-bold text-white sm:inline">관리자</span>
          </NavLink>
          <nav className="hidden h-full items-center md:flex">
            <NavLink to={view === "student" ? viewHref("admin") : nav.to} end={view === "admin"} className={({ isActive }) => cn("flex h-full w-24 items-center justify-center whitespace-nowrap border-b-2 text-sm", isActive || view === "student" ? "border-brand font-bold text-brand" : "border-transparent font-semibold text-ink-sub hover:text-ink")}>
              {nav.label}
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                leaveAdmin();
                navigate("/login?role=admin");
              }}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-purple-50"
            >
              <LogOut className="h-4 w-4" />로그아웃
            </button>
            <ViewSwitch />
          </div>
        </div>
      </header>
      <main className={`${PAGE_CONTAINER} py-8 sm:py-10`}>{children}</main>
    </div>
  );
}
