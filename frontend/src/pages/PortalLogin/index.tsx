import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ClipboardCheck, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { adminApi, ApiError, mockPortalApi, profileApi, type ConsentTerms } from "@/api/client";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { ADMIN_ID_PLACEHOLDER, saveAdminSession } from "@/lib/admin/session";
import { CONSENT_STORAGE_KEY } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { ConsentDialog } from "./ConsentDialog";

function readAgreedVersion(): string | null {
  try {
    return window.localStorage.getItem(CONSENT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveAgreedVersion(version: string) {
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, version);
  } catch {
    // 저장이 막힌 브라우저에서는 이번 방문에만 동의가 유지된다
  }
}

type Role = "student" | "admin";

export default function PortalLoginPage() {
  const navigate = useNavigate();
  const { selectStudent, isLoading } = useStudent();
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 개인정보 활용 동의는 최초 1회: 로그인 창보다 먼저 팝업으로 받고, 동의해야 로그인 창을 쓸 수 있다.
  // 이 브라우저에서 지금 약관 버전에 동의한 적이 있으면 팝업을 띄우지 않는다
  const [terms, setTerms] = useState<ConsentTerms | null>(null);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const role: Role = searchParams.get("role") === "admin" ? "admin" : "student";
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminId, setAdminId] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);

  async function handleAdminSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminId.trim() || !adminPassword || adminLoading) return;
    setAdminError(null);
    setAdminLoading(true);
    try {
      saveAdminSession(await adminApi.login(adminId.trim(), adminPassword));
      setAdminPassword("");
      navigate("/admin");
    } catch (e) {
      setAdminError(
        e instanceof ApiError && e.status === 401
          ? "관리자 아이디 또는 비밀번호가 맞지 않아요."
          : e instanceof ApiError
            ? e.message
            : "로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      );
    } finally {
      setAdminLoading(false);
    }
  }

  const loadTerms = useCallback(async () => {
    setTermsError(null);
    try {
      const next = await profileApi.terms();
      setTerms(next);
      const already = readAgreedVersion() === next.terms_version;
      setAgreed(already);
      setDialogOpen(!already);
    } catch (caught) {
      setTermsError(caught instanceof ApiError ? caught.message : "동의 내용을 불러오지 못했어요.");
    }
  }, []);
  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

  function handleAgree() {
    if (!terms) return;
    saveAgreedVersion(terms.terms_version);
    setAgreed(true);
    setDialogOpen(false);
  }

  async function enter(id: string) {
    await selectStudent(id);
    navigate("/scholarships");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!agreed || !studentId || !password || isLoading || busy) return;
    setError(null);
    setBusy(true);
    const normalizedId = studentId.trim().toUpperCase();
    try {
      await mockPortalApi.login(normalizedId, password);
      // 팝업에서 받은 동의를 학생별로 서버에 남긴다 (이미 지금 약관 버전에 동의했으면 그대로 둔다)
      const status = await profileApi.consent(normalizedId);
      if (!status.consented) await profileApi.agree(normalizedId);
      await enter(normalizedId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--sm-page-gray)] p-4 sm:p-8 lg:p-12">
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-6xl overflow-hidden rounded-[2rem] bg-white shadow-2xl shadow-purple-900/15 sm:min-h-[calc(100vh-4rem)] lg:grid-cols-[1.05fr_0.95fr]">
        <section className="relative flex flex-col bg-[image:var(--sm-login-gradient)] p-8 text-white sm:p-12 lg:p-16">
          <div className="flex items-center gap-3">
            <img src="/brand/snow-icon.svg" alt="SSA" className="h-14 w-14 rounded-2xl object-contain" />
            <div><p className="text-lg font-black tracking-tight">SNOW SCHOLARSHIP</p><p className="text-xs font-semibold text-purple-100">숙명여대 맞춤 장학 내비게이터</p></div>
          </div>
          <div className="my-auto py-16">
            <p className="text-sm font-bold text-purple-100">가상 포털 계정 로그인</p>
            <h1 className="mt-4 max-w-md text-3xl font-extrabold leading-[1.25] sm:text-4xl">
              <span className="block">내 조건에 맞는 장학금을</span>
              <span className="mt-2 block">한눈에 확인하세요.</span>
            </h1>
            <p className="mt-7 max-w-lg text-sm leading-7 text-purple-50/90">학적·성적·소득구간을 바탕으로 지원 가능한 장학금과 자격 조건을 확인하고,<br />준비해야 할 서류까지 한곳에서 안내받을 수 있습니다.</p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-purple-100"><ShieldCheck className="h-4 w-4" />실제 숙명포털 계정과 연결되지 않는 시연용 화면입니다.</div>
          <div className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full bg-[var(--sm-blue-soft)]/25" />
          <div className="pointer-events-none absolute right-20 top-24 h-20 w-20 rotate-12 rounded-3xl bg-[var(--sm-blue-soft)]/25" />
        </section>

        <section className="flex items-center justify-center p-7 sm:p-12 lg:p-16">
          <div className="w-full max-w-md">
            <div className="mb-9">
              <img src="/brand/snow-logo-horizontal.svg" alt="SSA SNOW Scholarship Assistant" className="mb-7 h-auto w-64 max-w-full object-contain" />
              <div role="tablist" aria-label="접속 유형" className="mb-7 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                {(["student", "admin"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="tab"
                    aria-selected={role === option}
                    onClick={() => setSearchParams(option === "admin" ? { role: "admin" } : {}, { replace: true })}
                    className={cn(
                      "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-bold transition-colors",
                      role === option ? "bg-white text-[var(--sm-royal-blue)] shadow-sm" : "text-slate-500 hover:text-slate-700",
                    )}
                  >
                    {option === "student" ? <UserRound className="h-4 w-4" /> : <ClipboardCheck className="h-4 w-4" />}
                    {option === "student" ? "학생" : "관리자"}
                  </button>
                ))}
              </div>
              <p className="text-xs font-extrabold tracking-[0.18em] text-[var(--sm-royal-blue)]">{role === "student" ? "SSA DEMO PORTAL" : "SSA ADMIN"}</p>
              <h2 className="mt-2 text-3xl font-extrabold text-slate-800">{role === "student" ? "포털 계정 로그인" : "장학팀 관리자"}</h2>
              <p className="mt-3 text-sm leading-6 text-slate-500">
                {role === "student"
                  ? "가상 학생 아이디와 데모 비밀번호를 입력해 주세요."
                  : "공고를 검수·수정하고, 승인한 공고만 학생 화면과 챗봇에 보이도록 관리해요."}
              </p>
            </div>

            {role === "admin" ? (
              <form className="space-y-5" onSubmit={handleAdminSubmit}>
                <label className="block">
                  <span className="mb-2 block text-sm font-bold text-slate-700">관리자 아이디</span>
                  <span className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 focus-within:border-[var(--sm-royal-light-blue)] focus-within:ring-4 focus-within:ring-[var(--sm-blue-ring)]">
                    <ClipboardCheck className="h-5 w-5 text-slate-400" />
                    <input className="h-14 w-full bg-transparent text-sm font-semibold uppercase outline-none placeholder:normal-case placeholder:font-normal placeholder:text-slate-400" value={adminId} onChange={(event) => setAdminId(event.target.value)} placeholder={`예: ${ADMIN_ID_PLACEHOLDER}`} autoComplete="username" />
                  </span>
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-bold text-slate-700">비밀번호</span>
                  <span className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 focus-within:border-[var(--sm-royal-light-blue)] focus-within:ring-4 focus-within:ring-[var(--sm-blue-ring)]">
                    <LockKeyhole className="h-5 w-5 text-slate-400" />
                    <input type="password" className="h-14 w-full bg-transparent text-sm outline-none placeholder:text-slate-400" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} placeholder="관리자 비밀번호" autoComplete="current-password" />
                  </span>
                </label>

                {adminError && <p role="alert" className="rounded-xl bg-ineligible-soft px-4 py-3 text-sm font-semibold text-ineligible">{adminError}</p>}

                <Button className="h-14 w-full bg-[var(--sm-royal-blue)] text-base hover:bg-[var(--sm-royal-blue-deep)]" size="lg" type="submit" disabled={!adminId.trim() || !adminPassword || adminLoading}>
                  관리자로 로그인
                </Button>
              </form>
            ) : (
            <form className="space-y-5" onSubmit={handleSubmit}>
              {!agreed && (
                <div role="status" className="flex flex-col gap-3 rounded-xl border border-check-line bg-check-soft p-4 text-sm text-check sm:flex-row sm:items-center">
                  <span className="flex-1 font-semibold">
                    {termsError ?? "개인정보 활용에 동의해야 로그인할 수 있어요."}
                  </span>
                  <Button type="button" variant="outline" size="sm" onClick={() => (terms ? setDialogOpen(true) : void loadTerms())}>
                    {terms ? "동의 내용 보기" : "다시 불러오기"}
                  </Button>
                </div>
              )}
              <fieldset disabled={!agreed} className="space-y-5 disabled:opacity-50">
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

              {error && <p role="alert" className="rounded-xl bg-ineligible-soft px-4 py-3 text-sm font-semibold text-ineligible">{error}</p>}

              <Button className="h-14 w-full bg-[var(--sm-royal-blue)] text-base hover:bg-[var(--sm-royal-blue-deep)]" size="lg" type="submit" disabled={!agreed || !studentId.trim() || !password || isLoading || busy}>
                {isLoading || busy ? "학생 정보 연동 중..." : "로그인하고 장학금 확인하기"}
              </Button>
              </fieldset>
            </form>
            )}
            <p className="mt-7 text-center text-xs text-slate-400">본 화면과 계정은 기능 개발 및 시연 전용입니다.</p>
          </div>
        </section>
      </div>
      {role === "student" && dialogOpen && terms && (
        <ConsentDialog terms={terms} onAgree={handleAgree} onDecline={() => setDialogOpen(false)} />
      )}
    </main>
  );
}
