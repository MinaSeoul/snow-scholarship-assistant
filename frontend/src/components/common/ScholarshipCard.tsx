import { Link } from "react-router-dom";
import { DdayBadge } from "./DdayBadge";
import { StatusBadge } from "./StatusBadge";
import { Button } from "@/components/ui/button";
import type { ScholarshipStatus } from "@/lib/constants";

interface ScholarshipCardProps {
  id: string; name: string; category: string; status: ScholarshipStatus; dday?: string | null;
  deadline?: string | null; isClosed?: boolean; conditions: string[];
}

export function ScholarshipCard({ id, name, category, status, dday, deadline, isClosed, conditions }: ScholarshipCardProps) {
  return <article className="surface flex gap-4 p-4"><DdayBadge label={dday} deadline={deadline} isClosed={isClosed} className="h-12 min-w-16" /><div className="min-w-0 flex-1"><div className="mb-2 flex flex-wrap items-center gap-2"><StatusBadge status={status} /><span className="text-xs font-semibold text-slate-500">{category}</span></div><h3 className="font-bold text-slate-900">{name}</h3><ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">{conditions.map((condition) => <li key={condition}>• {condition}</li>)}</ul></div><Button asChild size="sm" className="self-center"><Link to={`/scholarships/${id}`}>상세 보기</Link></Button></article>;
}
