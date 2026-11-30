import { CalendarDays, List } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

export function ViewToggle({ current, listHref, calendarHref }: { current: "list" | "calendar"; listHref: string; calendarHref: string }) {
  const options = [
    { key: "list", label: "리스트", href: listHref, icon: List },
    { key: "calendar", label: "캘린더", href: calendarHref, icon: CalendarDays },
  ] as const;
  return (
    <nav aria-label="보기 방식" className="inline-flex shrink-0 rounded-full border bg-slate-100 p-0.5">
      {options.map(({ key, label, href, icon: Icon }) => (
        <Link
          key={key}
          to={href}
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
