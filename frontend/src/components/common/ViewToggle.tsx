import { CalendarDays, List } from "lucide-react";
import { Link } from "react-router-dom";
import { saveViewMode, viewHref, type ViewGroup, type ViewMode } from "@/lib/viewPreference";
import { cn } from "@/lib/utils";

export function ViewToggle({ current, group }: { current: ViewMode; group: ViewGroup }) {
  const options = [
    { key: "list", label: "리스트", icon: List },
    { key: "calendar", label: "캘린더", icon: CalendarDays },
  ] as const;
  return (
    <nav aria-label="보기 방식" className="inline-flex shrink-0 rounded-full border bg-slate-100 p-0.5">
      {options.map(({ key, label, icon: Icon }) => (
        <Link
          key={key}
          to={viewHref(group, key)}
          onClick={() => saveViewMode(group, key)}
          aria-current={current === key ? "page" : undefined}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold",
            current === key ? "bg-white text-brand shadow-sm" : "text-slate-500 hover:text-slate-800",
          )}
        >
          <Icon className="h-3.5 w-3.5" />{label}
        </Link>
      ))}
    </nav>
  );
}
