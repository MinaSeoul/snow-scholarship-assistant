/** 관리자 화면과 학생 화면(관리자용)이 함께 쓰는 부품. 화면 전환 때 제목·본문 위치가 맞도록 같은 부품만 쓴다. */
import { SectionTitle } from "@/components/common/SectionTitle";
import type { ReactNode } from "react";
import { PageTitle } from "@/components/common/PageTitle";

/** 헤더·본문 공통 너비 (학생 화면 Layout과 같은 1180px) */
export const PAGE_CONTAINER = "mx-auto w-full max-w-[1180px] px-4 sm:px-6";

export const DETAIL_GRID = "grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]";

export function PageHeader(props: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <PageTitle {...props} />;
}

export function PageTop({ eyebrow, title }: { eyebrow: string; title: string }) {
  return <PageTitle back={{ to: "/admin", label: "검수 대기열" }} eyebrow={eyebrow} title={title} />;
}

export function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section>
      <SectionTitle className="mb-3">{title}</SectionTitle>
      <div className="surface p-5">{children}</div>
    </section>
  );
}
