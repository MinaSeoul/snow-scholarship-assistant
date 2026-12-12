import { SectionTitle } from "@/components/common/SectionTitle";
/**
 * 포털 정보 가져오기·동의 (계획서 C).
 *
 * 가상 포털 항목(GET /mock-portal/students/{id}/record)을 학생이 확인·수정하고 동의하면
 * POST /profile/import로 SSA 프로필로 바꿔 보여 준다.
 * - 서버는 아무것도 저장하지 않는다. 그래서 지금 판정은 그대로 서버의 가상 학생 정보로 한다.
 * - 동의하지 않으면 기록을 보내지 않고, 일반 검색만 쓴다는 안내를 보여 준다.
 */
import { ArrowLeft, Download, LockKeyhole, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ApiError, mockPortalApi, profileApi, type PortalRecord, type ProfileImportResponse } from "@/api/client";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { Loading } from "@/components/common/Loading";
import { PageTitle } from "@/components/common/PageTitle";
import { ProfileSections } from "@/components/common/profile/ProfileSections";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { FIELD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

type Kind = "text" | "number" | "list" | "select";
interface FieldSpec {
  key: keyof PortalRecord;
  label: string;
  kind: Kind;
  options?: readonly string[];
  hint?: string;
  readOnly?: boolean;
}

const FIELDS: FieldSpec[] = [
  { key: "student_number", label: "학번", kind: "text", readOnly: true },
  { key: "name", label: "성명", kind: "text" },
  { key: "program", label: "과정", kind: "select", options: ["학사", "석사", "박사", "석박사통합"] },
  { key: "enrollment_status", label: "학적 상태", kind: "select", options: ["재학", "휴학", "수료", "졸업"] },
  { key: "college", label: "단과대학", kind: "text" },
  { key: "department", label: "학과(부)", kind: "text" },
  { key: "majors", label: "전공", kind: "list", hint: "복수전공은 쉼표로 구분해요" },
  { key: "grade", label: "학년", kind: "number" },
  { key: "current_semester", label: "현재 학기", kind: "number" },
  { key: "completed_semesters", label: "이수 학기", kind: "number" },
  { key: "gpa_prev", label: "직전 학기 평점", kind: "number", hint: "4.5 만점" },
  { key: "gpa_total", label: "전체 평점", kind: "number", hint: "4.5 만점" },
  { key: "gpa_prev_43", label: "직전 학기 평점(4.3 만점)", kind: "number", hint: "4.3 만점" },
  { key: "gpa_total_43", label: "전체 평점(4.3 만점)", kind: "number", hint: "4.3 만점" },
  { key: "prev_semester_credits", label: "직전 학기 이수 학점", kind: "number" },
  { key: "current_semester_credits", label: "이번 학기 수강 학점", kind: "number" },
  { key: "volunteer_hours", label: "봉사활동 시간", kind: "number" },
  { key: "expected_graduation", label: "졸업 예정", kind: "text", hint: "YYYY-MM" },
  { key: "email", label: "이메일", kind: "text", hint: "마감 알림 메일을 받는 주소" },
  { key: "birth_date", label: "생년월일", kind: "text", hint: "YYYY-MM-DD (주민등록번호는 받지 않아요)" },
  { key: "residence_address", label: "거주지 주소", kind: "text", hint: "시·도와 시·군·구까지만 남기고 나머지는 버려요" },
];

/** FIELD_LABELS에 없는, 포털이 주지 않는 항목 이름 */
const EXTRA_LABELS: Record<string, string> = { housing_type: "주거 형태", scholarship_history: "기존 장학금 수혜 정보" };

type Draft = Record<string, string>;

function toDraft(record: PortalRecord): Draft {
  const draft: Draft = {};
  for (const f of FIELDS) {
    const value = record[f.key];
    draft[f.key] = value === null || value === undefined ? "" : Array.isArray(value) ? value.join(", ") : String(value);
  }
  return draft;
}

function toRecord(base: PortalRecord, draft: Draft): PortalRecord {
  const record: Record<string, unknown> = { ...base };
  for (const f of FIELDS) {
    const raw = (draft[f.key] ?? "").trim();
    if (f.kind === "list") record[f.key] = raw ? raw.split(",").map((v) => v.trim()).filter(Boolean) : null;
    else if (f.kind === "number") record[f.key] = raw === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
    else record[f.key] = raw || null;
  }
  return record as unknown as PortalRecord;
}

const INPUT = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft disabled:bg-slate-50 disabled:text-slate-500";

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-2 text-sm leading-6 text-slate-700">
      <span className="mt-1 shrink-0 text-brand">{icon}</span>
      <span className="text-wrap-ko">{children}</span>
    </li>
  );
}

export default function ProfileImportPage() {
  const { studentId } = useStudent();
  const [record, setRecord] = useState<PortalRecord | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProfileImportResponse | null>(null);

  const load = useCallback(async () => {
    if (!studentId) return;
    setLoadError(null);
    try {
      const value = await mockPortalApi.getRecord(studentId);
      setRecord(value);
      setDraft(toDraft(value));
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : "포털 정보를 불러오지 못했어요.");
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit() {
    if (consent === null || !record) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await profileApi.import(consent, consent ? toRecord(record, draft) : undefined));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "정보를 가져오지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link to="/profile" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-slate-900">
      <ArrowLeft className="h-4 w-4" />내 장학 프로필로
    </Link>
  );

  if (loadError) {
    return <Layout>{back}<EmptyState title="포털 정보를 불러오지 못했어요" description={loadError} actionLabel="다시 불러오기" onAction={() => void load()} /></Layout>;
  }
  if (!record) return <Layout>{back}<Loading label="포털 정보를 불러오고 있어요." /></Layout>;

  return (
    <Layout>
      {back}
      <PageTitle
        eyebrow="PORTAL IMPORT"
        title="포털 정보 가져오기"
        description="학교 포털의 학적·성적 정보를 장학 프로필로 옮겨요. 가져오기 전에 값을 확인하고 고칠 수 있어요."
      />

      <section className="surface mb-5 p-5">
        <SectionTitle className="mb-3">개인정보는 이렇게 다뤄요</SectionTitle>
        <ul className="grid gap-2">
          <Notice icon={<LockKeyhole className="h-4 w-4" />}>주민등록번호와 상세 주소는 받지 않아요. 주소는 시·도와 시·군·구까지만 남겨요.</Notice>
          <Notice icon={<ShieldCheck className="h-4 w-4" />}>가져온 정보는 서버에 저장하거나 기록하지 않고, 프로필로 바꾼 결과만 보여 드려요.</Notice>
          <Notice icon={<Download className="h-4 w-4" />}>동의하지 않으면 정보를 보내지 않고, 맞춤 판정 없이 일반 공고 검색만 쓸 수 있어요.</Notice>
        </ul>
        <p className="mt-3 text-xs text-slate-500">지금은 실제 학교 포털 대신 가상 포털 정보를 써요.</p>
      </section>

      <section className="surface mb-5 p-5">
        <SectionTitle className="mb-1">포털에서 받은 정보</SectionTitle>
        <p className="mb-4 text-xs text-slate-500">틀린 값이 있으면 고친 뒤 가져와 주세요. 비워 두면 “정보 없음”으로 판정돼요.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className="mb-1.5 block text-xs font-bold text-slate-600">{f.label}</span>
              {f.kind === "select" ? (
                <select className={INPUT} value={draft[f.key] ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}>
                  <option value="">정보 없음</option>
                  {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  className={INPUT}
                  inputMode={f.kind === "number" ? "decimal" : undefined}
                  value={draft[f.key] ?? ""}
                  disabled={f.readOnly}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                />
              )}
              {f.hint && <span className="mt-1 block text-[11px] text-slate-400">{f.hint}</span>}
            </label>
          ))}
        </div>
        {(record.scholarship_history?.length ?? 0) > 0 && (
          <p className="mt-4 text-xs text-slate-500">기존 장학금 수혜 정보 {record.scholarship_history?.length}건도 함께 가져와요.</p>
        )}
      </section>

      <section className="surface mb-5 p-5">
        <SectionTitle className="mb-3">정보 제공 동의</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="정보 제공 동의">
          {[
            { value: true, title: "동의해요", body: "위 정보로 장학 프로필을 만들고 맞춤 자격 판정을 받아요." },
            { value: false, title: "동의하지 않아요", body: "정보를 보내지 않고 일반 공고 검색만 써요." },
          ].map((o) => (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={consent === o.value}
              onClick={() => setConsent(o.value)}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors",
                consent === o.value ? "border-brand bg-brand-soft" : "border-slate-200 bg-white hover:bg-purple-50",
              )}
            >
              <p className={cn("font-bold", consent === o.value ? "text-brand" : "text-slate-800")}>{o.title}</p>
              <p className="text-wrap-ko mt-1 text-xs text-slate-500">{o.body}</p>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={() => void submit()} disabled={consent === null || busy}>
            {consent === false ? "동의하지 않고 계속하기" : "동의하고 가져오기"}
          </Button>
          {error && <p role="alert" className="text-sm font-semibold text-ineligible">{error}</p>}
        </div>
      </section>

      {result && (
        <section aria-live="polite" className="mb-8">
          {result.mode === "general" ? (
            <div className="surface p-5">
              <SectionTitle>동의하지 않았어요</SectionTitle>
              <p className="text-wrap-ko mt-1 text-sm text-slate-600">포털 정보를 보내지 않았어요. 맞춤 판정 없이 일반 공고 검색만 쓸 수 있어요. 언제든 이 화면에서 다시 동의할 수 있어요.</p>
            </div>
          ) : (
            <>
              <div className="mb-4 rounded-xl border border-eligible-line bg-eligible-soft p-4">
                <p className="font-bold text-eligible">장학 프로필로 바꿨어요</p>
                <p className="text-wrap-ko mt-1 text-xs text-slate-600">
                  서버에 저장하지 않은 미리보기예요. 시연에서는 자격 판정에 서버의 가상 학생 정보를 그대로 써요.
                </p>
              </div>
              {(result.not_provided?.length ?? 0) > 0 && (
                <p className="text-wrap-ko mb-3 rounded-lg bg-check-soft px-3 py-2 text-xs text-check">
                  포털이 주지 않아 비워 둔 정보: {result.not_provided?.map((k) => FIELD_LABELS[k] ?? EXTRA_LABELS[k] ?? k).join(", ")}. 이 정보가 필요한 조건은 “확인 전”으로 표시돼요.
                </p>
              )}
              {(result.warnings?.length ?? 0) > 0 && (
                <ul className="mb-3 grid gap-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  {result.warnings?.map((w) => <li key={w}>{w}</li>)}
                </ul>
              )}
              {result.profile && <ProfileSections student={result.profile} withContact />}
            </>
          )}
        </section>
      )}
    </Layout>
  );
}
