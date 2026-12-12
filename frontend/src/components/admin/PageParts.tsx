/** 관리자 화면과 학생 화면(관리자용)이 함께 쓰는 부품. 화면 전환 때 제목·본문 위치가 맞도록 같은 부품만 쓴다. */
import { SectionTitle } from "@/components/common/SectionTitle";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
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

type OpenCommand = { open: boolean; at: number } | null;

const OpenAll = createContext<OpenCommand>(null);

export function SectionGroup({ initiallyOpen, children }: { initiallyOpen: boolean; children: ReactNode }) {
  const [command, setCommand] = useState<OpenCommand>(null);
  const allOpen = command?.open ?? initiallyOpen;
  const Icon = allOpen ? ChevronsDownUp : ChevronsUpDown;
  return (
    <div className="space-y-3">
      <div className="flex h-8 justify-end">
        <button
          type="button"
          onClick={() => setCommand({ open: !allOpen, at: Date.now() })}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-slate-600 hover:bg-purple-50 hover:text-primary"
        >
          <Icon className="h-4 w-4" />{allOpen ? "모두 접기" : "모두 펼치기"}
        </button>
      </div>
      <OpenAll.Provider value={command}>{children}</OpenAll.Provider>
    </div>
  );
}

export function Section({ title, children, defaultOpen = true }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const command = useContext(OpenAll);
  useEffect(() => {
    if (command) setOpen(command.open);
  }, [command]);
  return (
    <section className="surface overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
        className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-purple-50"
      >
        <SectionTitle>{title}</SectionTitle>
        <ChevronDown className={cn("h-4 w-4 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="px-5 pb-5 pt-1">{children}</div>}
    </section>
  );
}
