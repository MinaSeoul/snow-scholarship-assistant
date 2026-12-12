import { ClipboardCheck, MonitorSmartphone } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { viewHref } from "@/lib/viewPreference";

/** 공고 하나를 보고 있으면 반대쪽에서도 같은 공고로 간다 (편집 ↔ 학생 화면 상세) */
export function ViewSwitch() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const current = pathname.startsWith("/admin/preview") ? "student" : "admin";
  const id = pathname.match(/^\/admin\/(?:scholarships|preview)\/(?!calendar$)([^/]+)/)?.[1];

  const targets = {
    admin: id ? `/admin/scholarships/${id}` : "/admin",
    student: id ? `/admin/preview/${id}` : viewHref("admin"),
  };
  const options = [
    { key: "admin", label: "관리자 화면", icon: ClipboardCheck },
    { key: "student", label: "학생 화면", icon: MonitorSmartphone },
  ] as const;

  return (
    <div role="group" aria-label="화면 전환" className="inline-flex shrink-0 gap-0.5 rounded-full border border-line bg-white p-0.5">
      {options.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={current === key}
          onClick={() => current !== key && navigate(targets[key])}
          title={key === "student" ? "모든 학생에게 공통으로 보이는 공고 화면" : "공고 검수·수정 화면"}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-colors",
            current === key ? "bg-purple-100 text-primary ring-1 ring-inset ring-purple-200" : "text-slate-500 hover:text-primary",
          )}
        >
          <Icon className="h-3.5 w-3.5" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
