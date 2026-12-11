import { ChevronDown, ChevronRight, FileText, LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useStudent } from "@/hooks/useStudent";
import { cn } from "@/lib/utils";

/** 헤더 우측 상단 프로필 박스 (1차 개발 멘토링: 프로필을 누르면 바로 이동하지 않고 세부 항목으로 나눠 이동).
 *  네이버처럼 이름·학번을 보여 주고 마이페이지, 마이페이지 안의 탭 바로가기, 로그아웃을 둔다. */
const SHORTCUTS = [
  { to: "/profile?tab=info", label: "학생 정보", hint: "학적·성적, 포털 정보 가져오기", icon: UserRound },
  { to: "/profile?tab=materials", label: "마스터 자소서·이력", hint: "지원서 작성에 쓰는 내 자료", icon: FileText },
];

export function ProfileMenu() {
  const { student, clearStudent } = useStudent();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // 다른 화면으로 이동하면 닫는다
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

  if (!student) {
    return (
      <button type="button" aria-label="학생 선택" onClick={() => navigate("/login")} className="flex h-9 items-center gap-1.5 rounded-full px-2 text-xs font-semibold hover:bg-purple-50">
        <UserRound aria-hidden strokeWidth={1.8} className="h-[22px] w-[22px] text-primary" />
        <span className="hidden sm:inline">학생 선택</span>
      </button>
    );
  }

  // 로그인 정보만 지우고 본인 확인 체크(학생·공고별 저장)는 남긴다 (프로필 페이지 로그아웃과 같음)
  const logout = () => { setOpen(false); clearStudent(); navigate("/login", { replace: true }); };
  const meta = [student.student_id, student.department, student.current_year ? `${student.current_year}학년` : null].filter(Boolean).join(" · ");

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`${student.display_name} 프로필 메뉴`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex h-9 items-center gap-1.5 rounded-full px-2 text-xs font-semibold hover:bg-purple-50", open && "bg-purple-50")}
      >
        <UserRound aria-hidden strokeWidth={1.8} className="h-[22px] w-[22px] text-primary" />
        <span className="hidden sm:inline">{student.display_name}</span>
        <ChevronDown aria-hidden className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div role="dialog" aria-label="내 프로필" className="absolute right-0 top-11 z-40 w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-white shadow-xl shadow-purple-900/10">
          <div className="flex items-center gap-3 px-4 pb-3 pt-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-primary"><UserRound className="h-6 w-6" strokeWidth={1.8} /></span>
            <div className="min-w-0">
              <p className="truncate font-bold text-slate-900">{student.display_name}</p>
              <p className="truncate text-xs text-slate-500">{meta}</p>
            </div>
          </div>
          <div className="px-4 pb-3">
            <Link to="/profile" className="flex h-9 w-full items-center justify-center rounded-lg bg-primary text-sm font-bold text-white hover:opacity-90">마이페이지</Link>
          </div>
          <ul className="border-t py-1">
            {SHORTCUTS.map(({ to, label, hint, icon: Icon }) => (
              <li key={to}>
                <Link to={to} className="flex items-center gap-3 px-4 py-2.5 hover:bg-purple-50">
                  <Icon aria-hidden className="h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-800">{label}</span>
                    <span className="block truncate text-[11px] text-slate-500">{hint}</span>
                  </span>
                  <ChevronRight aria-hidden className="h-4 w-4 text-slate-300" />
                </Link>
              </li>
            ))}
          </ul>
          <button type="button" onClick={logout} className="flex w-full items-center gap-2 border-t px-4 py-3 text-left text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-slate-700">
            <LogOut aria-hidden className="h-3.5 w-3.5" />로그아웃
          </button>
        </div>
      )}
    </div>
  );
}
