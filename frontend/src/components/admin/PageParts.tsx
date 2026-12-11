/** 관리자 화면과 학생 화면(관리자용)이 함께 쓰는 부품. 화면 전환 때 제목·본문 위치가 맞도록 같은 부품만 쓴다. */
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { PageTitle } from "@/components/common/PageTitle";

/** 헤더·본문 공통 너비 (학생 화면 Layout과 같은 1180px) */
export const PAGE_CONTAINER = "mx-auto w-full max-w-[1180px] px-4 sm:px-6";

export const DETAIL_GRID = "grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]";

export function PageHeader(props: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <PageTitle {...props} />;
}

export function PageTop({ title }: { title: string }) {
  return (
    <div className="mb-6">
      <Link to="/admin" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />검수 대기열
      </Link>
      <h1 className="text-wrap-ko text-3xl font-extrabold tracking-tight">{title}</h1>
    </div>
  );
}

export function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="surface p-5">
      <h2 className="font-bold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}
