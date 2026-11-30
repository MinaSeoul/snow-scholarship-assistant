import type { MouseEvent, ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

export interface PageTitleProps {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  back?: { to: string; label: string; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void };
}

/** 모든 화면(관리자 포함) 공통 제목. 새 화면도 이걸 써야 제목 크기·위치가 맞는다 */
export function PageTitle({ eyebrow, title, description, action, back }: PageTitleProps) {
  return (
    <>
      {back && (
        <Link to={back.to} onClick={back.onClick} className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" />
          {back.label}
        </Link>
      )}
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="text-wrap-ko mt-2 text-3xl font-extrabold tracking-tight">{title}</h1>
          {description && <p className="text-wrap-ko mt-2 text-sm text-slate-600">{description}</p>}
        </div>
        {action && <div className="flex flex-wrap items-center gap-2.5">{action}</div>}
      </header>
    </>
  );
}
