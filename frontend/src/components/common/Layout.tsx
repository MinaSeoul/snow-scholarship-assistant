import type { ReactNode } from "react";
import { Header } from "./Header";

/** 모든 학생 화면 공통 틀. 본문 폭은 1180px 하나로 통일 (관리자 화면 PAGE_CONTAINER와 같음) */
export function Layout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen"><Header /><main className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-6 sm:py-10">{children}</main></div>;
}
