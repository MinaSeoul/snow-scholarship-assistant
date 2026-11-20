import { useCallback, useEffect, useState } from "react";
import { Check, GraduationCap, Info, RefreshCw, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { mockPortalApi, type StudentSummary } from "@/api/client";
import { Loading } from "@/components/common/Loading";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { formatGpa } from "@/lib/format";
import { cn } from "@/lib/utils";

export default function PortalLoginPage() {
  const navigate = useNavigate();
  const { selectStudent, isLoading: isSelecting } = useStudent();
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStudents = useCallback(async () => {
    setIsLoading(true); setError(null);
    try { setStudents(await mockPortalApi.listStudents()); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "학생 목록을 불러오지 못했습니다."); }
    finally { setIsLoading(false); }
  }, []);
  useEffect(() => { void loadStudents(); }, [loadStudents]);

  async function handleStart() {
    if (!selectedId) return;
    try { await selectStudent(selectedId); navigate("/scholarships"); }
    catch {}
  }

  return <main className="min-h-screen bg-[radial-gradient(circle_at_top,#edf4ff_0,transparent_42%)] px-4 py-10 sm:py-16"><div className="mx-auto max-w-5xl"><div className="mb-8 text-center"><div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-[#13264b] text-white shadow-lg"><GraduationCap /></div><p className="eyebrow">SSA DEMO PORTAL</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">가상 포털 연동</h1><p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-500">가상 학생 정보를 이용해 맞춤 장학금 탐색 기능을 체험할 수 있습니다.</p></div><div className="mb-6 grid gap-3 rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-900 sm:grid-cols-2"><p className="flex gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />실제 숙명포털 계정과 연결되지 않습니다.</p><p className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0" />모든 학생 정보는 시연을 위해 생성한 가상 데이터입니다.</p></div>{isLoading ? <Loading label="가상 학생 목록을 불러오고 있어요." /> : error ? <div className="surface p-8 text-center"><p className="font-bold">학생 목록을 불러오지 못했습니다.</p><p className="mt-2 text-sm text-slate-500">{error}</p><Button variant="outline" className="mt-5" onClick={loadStudents}><RefreshCw className="h-4 w-4" />다시 시도</Button></div> : <section><div className="mb-4"><h2 className="text-lg font-extrabold">체험할 학생을 선택해 주세요</h2><p className="mt-1 text-sm text-slate-500">서로 다른 판정 상황을 확인할 수 있는 테스트 프로필입니다.</p></div><div className="grid gap-4 md:grid-cols-3">{students.map((student) => { const selected = selectedId === student.student_id; return <button key={student.student_id} onClick={() => setSelectedId(student.student_id)} className={cn("surface relative p-5 text-left transition hover:-translate-y-0.5 hover:border-blue-300", selected && "border-2 border-primary ring-4 ring-blue-100")}><span className={cn("absolute right-4 top-4 grid h-6 w-6 place-items-center rounded-full border", selected ? "border-primary bg-primary text-white" : "border-slate-200 text-transparent")}><Check className="h-3.5 w-3.5" /></span><span className="text-[11px] font-bold text-blue-600">{student.student_id}</span><h3 className="mt-1 text-lg font-extrabold">{student.display_name}</h3><p className="mt-2 min-h-10 pr-5 text-xs leading-5 text-slate-500">{student.scenario_description}</p><dl className="mt-4 grid grid-cols-2 gap-2 border-t pt-4 text-xs"><div><dt className="text-slate-400">학적·학기</dt><dd className="mt-1 font-bold">{student.enrollment_status ?? "미입력"} · {student.current_semester ? `${student.current_semester}학기` : "미입력"}</dd></div><div><dt className="text-slate-400">직전 평점</dt><dd className="mt-1 font-bold">{formatGpa(student.gpa_prev)}</dd></div></dl></button>; })}</div><div className="surface mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold">선택한 프로필로 추천 시뮬레이션을 시작합니다.</p><p className="mt-1 text-xs text-slate-500">학생 ID만 브라우저에 저장되며 실제 인증 세션이나 개인정보는 생성하지 않습니다.</p></div><Button size="lg" disabled={!selectedId || isSelecting} onClick={handleStart}>{isSelecting ? "프로필 연동 중..." : "선택한 학생으로 시작하기"}</Button></div></section>}<p className="mt-8 text-center text-xs text-slate-400">본 화면과 데이터는 기능 개발 및 시연 전용입니다.</p></div></main>;
}
