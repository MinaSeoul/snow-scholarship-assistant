import { Construction } from "lucide-react";
import { Layout } from "@/components/common/Layout";

export default function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return <Layout><div className="mb-8"><p className="eyebrow">SSA SERVICE</p><h1 className="mt-2 text-3xl font-extrabold">{title}</h1><p className="mt-2 text-sm text-slate-500">{description}</p></div><div className="surface flex min-h-[360px] flex-col items-center justify-center text-center"><span className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-purple-50 text-purple-700"><Construction /></span><h2 className="text-lg font-extrabold">서비스 준비 중입니다</h2><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">공통 개발 환경과 페이지 연결을 먼저 완료했습니다. 이 기능의 실제 데이터 조회와 판정은 다음 구현 단계에서 제공됩니다.</p></div></Layout>;
}
