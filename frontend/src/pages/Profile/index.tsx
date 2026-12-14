import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { Bell, CheckCircle2, FileText, GraduationCap, LogOut, UserRound } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { profileApi, type ProfileEdits } from "@/api/client";
import { DetailCard, DetailSection } from "@/components/common/DetailParts";
import { EmptyState } from "@/components/common/EmptyState";
import { Layout } from "@/components/common/Layout";
import { PageTitle } from "@/components/common/PageTitle";
import { Loading } from "@/components/common/Loading";
import { ProfileMaterials } from "@/components/common/profile/ProfileMaterials";
import type { FieldSource } from "@/components/common/profile/ProfileField";
import { ProfileEditContext } from "@/components/common/profile/ProfileEditContext";
import { PROFILE_SECTION_TITLES, ProfileSections } from "@/components/common/profile/ProfileSections";
import { Button } from "@/components/ui/button";
import { useStudent } from "@/hooks/useStudent";
import { cn } from "@/lib/utils";
import { NotificationsTab } from "./NotificationsTab";
import { SsaFieldsForm } from "./SsaFieldsForm";

/** 마이페이지 탭. 헤더 프로필 박스의 바로가기가 ?tab= 으로 바로 연다 */
const TABS = [
  { key: "info", label: "학생 정보", icon: UserRound },
  { key: "materials", label: "마스터 자소서·이력", icon: FileText },
  { key: "notifications", label: "알림", icon: Bell },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function ProfilePage() {
  const navigate = useNavigate(); const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: TabKey = TABS.some((t) => t.key === tabParam) ? (tabParam as TabKey) : "info";
  const selectTab = (key: TabKey) => setSearchParams(key === "info" ? {} : { tab: key }, { replace: true });
  const { student, portalSyncedAt, isLoading, error, reloadStudent, clearStudent, replaceStudent } = useStudent();
  const [edits, setEdits] = useState<ProfileEdits | null>(null);
  const studentId = student?.student_id;
  const [openSections, setOpenSections] = useState<string[]>([]);
  const allOpen = openSections.length === PROFILE_SECTION_TITLES.length;
  const toggle = {
    isOpen: (title: string) => openSections.includes(title),
    onToggle: (title: string) => setOpenSections((prev) => (prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title])),
  };
  const loadEdits = useCallback(async () => {
    if (!studentId) return;
    try { setEdits(await profileApi.edits(studentId)); } catch { setEdits(null); }
  }, [studentId]);
  useEffect(() => { void loadEdits(); }, [loadEdits]);
  const sources = useMemo(() => {
    if (!edits) return undefined;
    const map: Record<string, FieldSource> = {};
    for (const name of edits.portal_fields) map[name] = "portal";
    for (const name of edits.ssa_fields) map[name] = "ssa";
    return map;
  }, [edits]);
  function handleSaved(next: ProfileEdits) { setEdits(next); replaceStudent(next.profile); }
  const saveField = async (changes: Record<string, unknown>) => { if (studentId) handleSaved(await profileApi.saveEdits(studentId, changes)); };
  // 로그인 정보만 지우고 본인 확인 체크(학생·공고별 저장)는 남겨서, 다시 로그인하면 이어서 볼 수 있게 한다
  const logout = () => { clearStudent(); navigate("/login", { replace: true }); };
  if (isLoading) return <Layout><Loading label="학생 프로필을 불러오고 있어요." /></Layout>;
  if (!student) return <Layout><EmptyState title="선택된 학생이 없습니다" description={error || "가상 포털에서 체험할 학생을 먼저 선택해 주세요."} actionLabel={error ? "다시 불러오기" : "학생 선택하기"} onAction={error ? () => void reloadStudent() : () => navigate("/login")} /></Layout>;
  const portalStatus = <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
    <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />
    <span>포털 정보 연동됨</span>
    {portalSyncedAt ? <time dateTime={portalSyncedAt}>· {new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(portalSyncedAt))} 기준</time> : <span>· 다음 로그인부터 연동 시각이 표시돼요</span>}
  </span>;
  return (
    <Layout>
      <PageTitle eyebrow="MY PAGE" title="마이페이지" description="장학금 자격 확인에 쓰는 학생 정보와 지원서 작성에 쓰는 내 자료를 관리해요." />
      <div className="mb-6 flex flex-wrap items-center gap-4 rounded-xl border bg-white px-4 py-6 sm:px-5">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary text-white"><GraduationCap className="h-6 w-6" /></div>
        <div className="min-w-0 flex-1"><h2 className={SECTION_TITLE}>{student.display_name}</h2><p className="text-xs font-semibold text-slate-600">{student.student_number ?? student.student_id}</p></div>
        <Button variant="outline" className="h-8 border-purple-200 px-3.5 text-[13px] text-primary hover:bg-purple-50" onClick={logout}><LogOut className="h-4 w-4" />로그아웃</Button>
      </div>
      <div role="tablist" aria-label="마이페이지 메뉴" className="mb-8 grid grid-cols-3 rounded-xl bg-slate-100 p-1 sm:inline-grid sm:min-w-[30rem]">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" role="tab" id={`profile-tab-${key}`} aria-selected={tab === key} aria-controls={`profile-panel-${key}`} onClick={() => selectTab(key)}
            className={cn("inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-bold sm:px-4 transition-colors", tab === key ? "bg-white text-primary shadow-sm" : "text-slate-500 hover:text-slate-700")}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </div>
      {tab === "info" ? (
        <div role="tabpanel" id="profile-panel-info" aria-labelledby="profile-tab-info">
          <DetailSection title="학생 정보" note={<span className="flex flex-wrap items-center gap-3">{portalStatus}<button type="button" onClick={() => setOpenSections(allOpen ? [] : PROFILE_SECTION_TITLES)} className="font-bold text-primary hover:underline">{allOpen ? "모두 접기" : "모두 펼치기"}</button></span>}>
            <DetailCard><ProfileEditContext.Provider value={edits ? { student, save: saveField } : null}><ProfileSections student={student} sources={sources} toggle={toggle} /></ProfileEditContext.Provider></DetailCard>
          </DetailSection>
          {edits && <SsaFieldsForm key={student.student_id} student={student} edits={edits} onSaved={handleSaved} />}
        </div>
      ) : tab === "materials" ? (
        <div role="tabpanel" id="profile-panel-materials" aria-labelledby="profile-tab-materials">
          <ProfileMaterials studentId={student.student_id} />
        </div>
      ) : (
        <div role="tabpanel" id="profile-panel-notifications" aria-labelledby="profile-tab-notifications">
          <NotificationsTab student={student} />
        </div>
      )}
    </Layout>
  );
}
