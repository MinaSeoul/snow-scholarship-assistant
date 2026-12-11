import { SECTION_TITLE } from "@/components/common/SectionTitle";
import { Download, GraduationCap, LogOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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
import { SsaFieldsForm } from "./SsaFieldsForm";

export default function ProfilePage() {
  const navigate = useNavigate(); const { student, isLoading, error, reloadStudent, clearStudent, replaceStudent } = useStudent();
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
  return <Layout><PageTitle eyebrow="MY PROFILE" title="내 장학 프로필" description="장학금 자격 확인에 쓰는 학생 정보예요." /><div className="mb-9 flex flex-wrap items-center gap-4 rounded-xl border bg-white px-4 py-6 sm:px-5"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary text-white"><GraduationCap className="h-6 w-6" /></div><div className="min-w-0 flex-1"><h2 className={SECTION_TITLE}>{student.display_name}</h2><p className="text-xs font-semibold text-slate-600">{student.student_id}</p></div><div className="flex flex-wrap gap-2"><Button asChild variant="outline" className="h-8 border-purple-200 px-3.5 text-[13px] text-primary hover:bg-purple-50"><Link to="/profile/import"><Download className="h-4 w-4" />포털 정보 가져오기</Link></Button><Button variant="outline" className="h-8 border-purple-200 px-3.5 text-[13px] text-primary hover:bg-purple-50" onClick={logout}><LogOut className="h-4 w-4" />로그아웃</Button></div></div><DetailSection title="학생 정보" note={<button type="button" onClick={() => setOpenSections(allOpen ? [] : PROFILE_SECTION_TITLES)} className="font-bold text-primary hover:underline">{allOpen ? "모두 접기" : "모두 펼치기"}</button>}><DetailCard><ProfileEditContext.Provider value={edits ? { student, save: saveField } : null}><ProfileSections student={student} sources={sources} toggle={toggle} /></ProfileEditContext.Provider></DetailCard></DetailSection>{edits && <SsaFieldsForm key={student.student_id} student={student} edits={edits} onSaved={handleSaved} />}<ProfileMaterials studentId={student.student_id} /></Layout>;
}
