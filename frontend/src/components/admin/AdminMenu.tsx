import { ChevronDown, ChevronRight, LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAdminSession } from "@/lib/admin/session";
import { cn } from "@/lib/utils";

export function AdminMenu() {
  const { session, leaveAdmin } = useAdminSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [location.pathname, location.search]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const name = session?.name || "장학팀 관리자";
  const logout = () => {
    setOpen(false);
    leaveAdmin();
    navigate("/login?role=admin");
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`${name} 관리자 메뉴`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex h-9 items-center gap-1.5 rounded-full px-2 text-xs font-semibold hover:bg-purple-50", open && "bg-purple-50")}
      >
        <UserRound aria-hidden strokeWidth={1.8} className="h-[22px] w-[22px] text-primary" />
        <span className="hidden sm:inline">{name}</span>
        <ChevronDown aria-hidden className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div role="dialog" aria-label="관리자 메뉴" className="absolute right-0 top-11 z-40 w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-white shadow-xl shadow-purple-900/10">
          <div className="flex items-center gap-3 px-4 py-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-primary"><UserRound className="h-6 w-6" strokeWidth={1.8} /></span>
            <div className="min-w-0">
              <p className="truncate font-bold text-slate-900">{name}</p>
              <p className="truncate text-xs text-slate-500">{session?.admin_id ?? ""}</p>
            </div>
          </div>
          <ul className="border-t py-1">
            <li>
              <Link to="/admin/profile" className="flex items-center gap-3 px-4 py-2.5 hover:bg-purple-50">
                <UserRound aria-hidden className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-800">관리자 프로필</span>
                  <span className="block truncate text-[11px] text-slate-500">검수 현황·최근 처리 기록</span>
                </span>
                <ChevronRight aria-hidden className="h-4 w-4 text-slate-300" />
              </Link>
            </li>
          </ul>
          <button type="button" onClick={logout} className="flex w-full items-center gap-2 border-t px-4 py-3 text-left text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-700">
            <LogOut aria-hidden className="h-3.5 w-3.5" />로그아웃
          </button>
        </div>
      )}
    </div>
  );
}
