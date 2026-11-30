import { useState, type FormEvent } from "react";
import { LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ApiError, mockPortalApi } from "@/api/client";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";

export default function PortalLoginPage() {
  const navigate = useNavigate();
  const { selectStudent, isLoading } = useStudent();
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [hasConsented, setHasConsented] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!studentId || !password || !hasConsented || isLoading) return;
    setError(null);
    const normalizedId = studentId.trim().toUpperCase();
    try {
      await mockPortalApi.login(normalizedId, password);
      await selectStudent(normalizedId);
      navigate("/scholarships");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
  }

  return (
    <main className="min-h-screen bg-[var(--sm-page-gray)] p-4 sm:p-8 lg:p-12">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-6xl overflow-hidden rounded-[2rem] bg-white shadow-[0_24px_80px_rgba(15,40,80,0.15)] sm:min-h-[calc(100vh-4rem)] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative flex flex-col bg-[image:var(--sm-login-gradient)] p-8 text-white sm:p-12 lg:p-16">
          <div className="flex items-center gap-3">
            <img src="/brand/snow-icon.svg" alt="SSA" className="h-14 w-14 rounded-2xl object-contain" />
            <div><p className="text-lg font-black tracking-tight">SNOW SCHOLARSHIP</p><p className="text-xs font-semibold text-blue-100">숙명여대 맞춤 장학 내비게이터</p></div>
          </div>
          <div className="my-auto py-16">
            <p className="text-sm font-bold text-blue-100">가상 포털 계정 로그인</p>
            <h1 className="mt-4 max-w-md text-3xl font-extrabold leading-[1.25] sm:text-4xl">
              <span className="block">내 조건에 맞는 장학금을</span>
              <span className="mt-2 block">한눈에 확인하세요.</span>
            </h1>
            <p className="mt-7 max-w-lg text-sm leading-7 text-blue-50/90">학적·성적·소득구간을 바탕으로 지원 가능한 장학금과 자격 조건을 확인하고,<br />준비해야 할 서류까지 한곳에서 안내받을 수 있습니다.</p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-100"><ShieldCheck className="h-4 w-4" />실제 숙명포털 계정과 연결되지 않는 시연용 화면입니다.</div>
          <div className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full bg-[var(--sm-blue-soft)]/25" />
          <div className="pointer-events-none absolute right-20 top-24 h-20 w-20 rotate-12 rounded-3xl bg-[var(--sm-blue-soft)]/25" />
        </section>

        <section className="flex items-center justify-center p-7 sm:p-12 lg:p-16">
          <div className="w-full max-w-md">
            <div className="mb-9">
              <img src="/brand/snow-logo-horizontal.svg" alt="SSA SNOW Scholarship Assistant" className="mb-7 h-auto w-64 max-w-full object-contain" />
              <p className="text-xs font-extrabold tracking-[0.18em] text-[var(--sm-royal-blue)]">SSA DEMO PORTAL</p>
              <h2 className="mt-2 text-3xl font-extrabold text-slate-800">포털 계정 로그인</h2>
              <p className="mt-3 text-sm leading-6 text-slate-500">가상 학생 아이디와 데모 비밀번호를 입력해 주세요.</p>
            </div>

            <form className="space-y-5" onSubmit={handleSubmit}>
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-700">가상 학생 아이디</span>
                <span className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 focus-within:border-[var(--sm-royal-light-blue)] focus-within:ring-4 focus-within:ring-[var(--sm-blue-ring)]">
                  <UserRound className="h-5 w-5 text-slate-400" />
                  <input className="h-14 w-full bg-transparent text-sm font-semibold uppercase outline-none placeholder:normal-case placeholder:font-normal placeholder:text-slate-400" value={studentId} onChange={(event) => setStudentId(event.target.value)} placeholder="예: VS-0001" autoComplete="username" />
                </span>
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-bold text-slate-700">비밀번호</span>
                <span className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 focus-within:border-[var(--sm-royal-light-blue)] focus-within:ring-4 focus-within:ring-[var(--sm-blue-ring)]">
                  <LockKeyhole className="h-5 w-5 text-slate-400" />
                  <input type="password" className="h-14 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="데모 비밀번호" autoComplete="current-password" />
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-4 text-sm leading-5 text-slate-600">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300" checked={hasConsented} onChange={(event) => setHasConsented(event.target.checked)} />
                <span>맞춤 장학금 추천을 위해 선택한 가상 학생의 학적·성적·경제·자격·장학 정보를 활용하는 데 동의합니다.</span>
              </label>

              {error && <p role="alert" className="rounded-xl bg-ineligible-soft px-4 py-3 text-sm font-semibold text-ineligible">{error}</p>}

              <Button className="h-14 w-full bg-[var(--sm-royal-blue)] text-base hover:bg-[var(--sm-royal-blue-deep)]" size="lg" type="submit" disabled={!studentId.trim() || !password || !hasConsented || isLoading}>
                {isLoading ? "학생 정보 연동 중..." : "로그인하고 장학금 확인하기"}
              </Button>
            </form>
            <p className="mt-7 text-center text-xs text-slate-400">본 화면과 계정은 기능 개발 및 시연 전용입니다.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
