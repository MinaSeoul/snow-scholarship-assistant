import { BriefcaseBusiness, GraduationCap, House, Mail, MapPin, WalletCards } from "lucide-react";
import type { StudentProfile } from "@/api/client";
import { displayValue, formatBirthDate, formatBoolean, formatGpa, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ProfileField, type FieldSource } from "./ProfileField";
import { ProfileSection, type ProfileSectionToggle, type ProfileSectionVariant } from "./ProfileSection";

export interface StudentProfileSectionProps {
  student: StudentProfile;
  variant?: ProfileSectionVariant;
  /** 항목 이름 → 출처. 주면 포털 연동 항목의 라벨 옆에 🔒를 보여 준다 */
  sources?: Partial<Record<string, FieldSource>>;
  toggle?: ProfileSectionToggle;
}

export const PROFILE_SECTION_TITLES = ["학적·성적", "경제 상황·기존 지원", "지역·기본 자격", "특수 자격", "취업·재직·활동"];

export function AcademicProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  const majors = student.majors == null ? "미입력" : student.majors.length ? student.majors.join(", ") : "해당 없음";
  const academicFields = student.academic_fields == null ? "미입력" : student.academic_fields.length ? student.academic_fields.join(", ") : "해당 없음";
  return (
    <ProfileSection title="학적·성적" editable={["admission_type"]} icon={GraduationCap} variant={variant} toggle={toggle}>
      <ProfileField label="학위 과정" value={displayValue(student.degree)} variant={variant} source={sources?.degree} />
      <ProfileField label="학적 상태" value={displayValue(student.enrollment_status)} variant={variant} source={sources?.enrollment_status} />
      <ProfileField label="현재 학년" value={displayValue(student.current_year, "학년")} variant={variant} source={sources?.current_year} />
      <ProfileField label="현재 학기" value={displayValue(student.current_semester, "학기")} variant={variant} source={sources?.current_semester} />
      <ProfileField label="전체 이수학기" value={displayValue(student.completed_semesters, "학기")} variant={variant} source={sources?.completed_semesters} />
      <ProfileField label="단과대학" value={displayValue(student.college)} variant={variant} source={sources?.college} />
      <ProfileField label="학부·학과" value={displayValue(student.department)} variant={variant} source={sources?.department} />
      <ProfileField label="전공" value={majors} variant={variant} source={sources?.majors} />
      <ProfileField label="전공 계열" value={academicFields} variant={variant} source={sources?.academic_fields} />
      <ProfileField label="직전 학기 평점" value={formatGpa(student.gpa_prev)} variant={variant} source={sources?.gpa_prev} />
      <ProfileField label="전체 평점" value={formatGpa(student.gpa_total)} variant={variant} source={sources?.gpa_total} />
      <ProfileField label="직전 학기 평점(4.3 만점)" value={formatGpa(student.gpa_prev_43, 4.3)} variant={variant} source={sources?.gpa_prev_43} />
      <ProfileField label="전체 평점(4.3 만점)" value={formatGpa(student.gpa_total_43, 4.3)} variant={variant} source={sources?.gpa_total_43} />
      <ProfileField label="직전 학기 이수학점" value={formatNumber(student.prev_semester_credits, "학점")} variant={variant} source={sources?.prev_semester_credits} />
      <ProfileField label="이번 학기 수강 학점" value={formatNumber(student.current_semester_credits, "학점")} variant={variant} source={sources?.current_semester_credits} />
      <ProfileField label="졸업학기 여부" value={formatBoolean(student.is_graduating_semester)} variant={variant} source={sources?.is_graduating_semester} />
      <ProfileField label="입학 유형" value={displayValue(student.admission_type)} variant={variant} source={sources?.admission_type} name="admission_type" />
      <ProfileField label="수업연한" value={displayValue(student.program_length_years, "년")} variant={variant} source={sources?.program_length_years} />
    </ProfileSection>
  );
}

export function FinancialProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  const incomeBracket = student.income_bracket == null || student.income_bracket === 11 ? "정보 없음" : `${student.income_bracket}구간`;
  const scholarshipHistory = student.scholarship_history == null
    ? "미입력"
    : student.scholarship_history.length
      ? student.scholarship_history.map((item) => `${item.scholarship_name} (${item.semester})`).join(", ")
      : "수혜 이력 없음";
  return (
    <ProfileSection title="경제 상황·기존 지원" editable={["income_bracket"]} icon={WalletCards} variant={variant} toggle={toggle}>
      <ProfileField label="학자금 지원구간" value={incomeBracket} variant={variant} source={sources?.income_bracket} name="income_bracket" />
      <ProfileField label="기존 장학금 수혜 정보" value={scholarshipHistory} variant={variant} source={sources?.scholarship_history} className={variant === "full" ? "sm:col-span-2" : undefined} />
    </ProfileSection>
  );
}

export function RegionProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  return (
    <ProfileSection title="지역·기본 자격" editable={["nationality", "hometown_region", "housing_type"]} icon={MapPin} variant={variant} toggle={toggle}>
      <ProfileField label="생년월일" value={formatBirthDate(student.birth_date)} variant={variant} source={sources?.birth_date} />
      <ProfileField label="국적" value={displayValue(student.nationality)} variant={variant} source={sources?.nationality} name="nationality" />
      <ProfileField label="출신 지역" value={displayValue(student.hometown_region)} variant={variant} source={sources?.hometown_region} name="hometown_region" />
      <ProfileField label="현재 거주 지역" value={displayValue(student.residence_region)} variant={variant} source={sources?.residence_region} />
      <ProfileField label="주거 형태" value={displayValue(student.housing_type)} variant={variant} source={sources?.housing_type} name="housing_type" />
    </ProfileSection>
  );
}

export function SpecialStatusProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  const specialStatus = student.special_status == null ? "미입력" : student.special_status.length ? student.special_status.join(", ") : "해당 없음";
  return (
    <ProfileSection title="특수 자격" editable={["special_status"]} icon={House} variant={variant} toggle={toggle}>
      <ProfileField label="해당 항목" value={specialStatus} variant={variant} source={sources?.special_status} name="special_status" />
    </ProfileSection>
  );
}

export function ActivityProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  const activities = student.activities == null ? "미입력" : student.activities.length ? student.activities.join(", ") : "해당 없음";
  return (
    <ProfileSection title="취업·재직·활동" editable={["employed", "activities"]} icon={BriefcaseBusiness} variant={variant} toggle={toggle}>
      <ProfileField label="재직 여부" value={formatBoolean(student.employed, "재직", "미재직")} variant={variant} source={sources?.employed} name="employed" />
      <ProfileField label="봉사활동 시간" value={formatNumber(student.volunteer_hours, "시간")} variant={variant} source={sources?.volunteer_hours} />
      <ProfileField label="교내외 활동" value={activities} variant={variant} source={sources?.activities} name="activities" />
    </ProfileSection>
  );
}

/** 마감 알림 메일을 받는 주소. 판정에 쓰지 않는 개인정보라 학생 정보 묶음(ProfileSections)에는 넣지 않고,
 *  마이페이지 「알림」 탭과 포털 정보 가져오기 결과(withContact)에서만 보여 준다 */
export function ContactProfileSection({ student, variant = "full", sources, toggle }: StudentProfileSectionProps) {
  return (
    <ProfileSection title="연락처·알림" icon={Mail} variant={variant} toggle={toggle}>
      <ProfileField label="이메일" value={displayValue(student.email)} variant={variant} source={sources?.email} />
      <ProfileField
        label="마감 알림 메일"
        value={student.email ? "알림을 켠 관심 공고의 마감 7일 전·1일 전에 보내요" : "이메일이 없어 알림함으로만 알려 드려요"}
        variant={variant}
      />
    </ProfileSection>
  );
}

export function ProfileSections({ student, variant = "full", sources, toggle, withContact = false }: StudentProfileSectionProps & { withContact?: boolean }) {
  return (
    <div className={toggle ? "divide-y divide-slate-100" : cn("grid", variant === "compact" ? "gap-3" : "gap-5")}>
      <AcademicProfileSection student={student} variant={variant} sources={sources} toggle={toggle} />
      <FinancialProfileSection student={student} variant={variant} sources={sources} toggle={toggle} />
      <RegionProfileSection student={student} variant={variant} sources={sources} toggle={toggle} />
      <SpecialStatusProfileSection student={student} variant={variant} sources={sources} toggle={toggle} />
      <ActivityProfileSection student={student} variant={variant} sources={sources} toggle={toggle} />
      {withContact && <ContactProfileSection student={student} variant={variant} sources={sources} />}
    </div>
  );
}
