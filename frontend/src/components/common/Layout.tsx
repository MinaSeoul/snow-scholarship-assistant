import type { ReactNode } from "react";
import { Header } from "./Header";

export function Layout({ children, width = "wide" }: { children: ReactNode; width?: "wide" | "narrow" }) {
  return <div className="min-h-screen"><Header /><main className={`mx-auto w-full px-4 py-8 sm:px-6 sm:py-10 ${width === "narrow" ? "max-w-4xl" : "max-w-[1180px]"}`}>{children}</main></div>;
}
