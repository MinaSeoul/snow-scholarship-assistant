import { BriefcaseBusiness, GraduationCap, House, Mail, MapPin, WalletCards } from "lucide-react";
import type { StudentProfile } from "@/api/client";
import { displayValue, formatBoolean, formatGpa, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ProfileField } from "./ProfileField";
import { ProfileSection, type ProfileSectionVariant } from "./ProfileSection";

export interface StudentProfileSectionProps {
  student: StudentProfile;
  variant?: ProfileSectionVariant;
}

export function AcademicProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  const majors = student.majors == null ? "미입력" : student.majors.length ? student.majors.join(", ") : "해당 없음";
  const academicFields = student.academic_fields == null ? "미입력" : student.academic_fields.length ? student.academic_fields.join(", ") : "해당 없음";
  return (
    <ProfileSection number={1} title="학적·성적" icon={GraduationCap} variant={variant}>
      <ProfileField label="학위 과정" value={displayValue(student.degree)} variant={variant} />
      <ProfileField label="학적 상태" value={displayValue(student.enrollment_status)} variant={variant} />
      <ProfileField label="현재 학년" value={displayValue(student.current_year, "학년")} variant={variant} />
      <ProfileField label="현재 학기" value={displayValue(student.current_semester, "학기")} variant={variant} />
      <ProfileField label="전체 이수학기" value={displayValue(student.completed_semesters, "학기")} variant={variant} />
      <ProfileField label="단과대학" value={displayValue(student.college)} variant={variant} />
      <ProfileField label="학부·학과" value={displayValue(student.department)} variant={variant} />
      <ProfileField label="전공" value={majors} variant={variant} />
      <ProfileField label="전공 계열" value={academicFields} variant={variant} />
      <ProfileField label="직전 학기 평점" value={formatGpa(student.gpa_prev)} variant={variant} />
      <ProfileField label="전체 평점" value={formatGpa(student.gpa_total)} variant={variant} />
      <ProfileField label="직전 학기 이수학점" value={formatNumber(student.prev_semester_credits, "학점")} variant={variant} />
      <ProfileField label="이번 학기 수강 학점" value={formatNumber(student.current_semester_credits, "학점")} variant={variant} />
      <ProfileField label="졸업학기 여부" value={formatBoolean(student.is_graduating_semester)} variant={variant} />
      <ProfileField label="입학 유형" value={displayValue(student.admission_type)} variant={variant} />
      <ProfileField label="수업연한" value={displayValue(student.program_length_years, "년")} variant={variant} />
    </ProfileSection>
  );
}

export function FinancialProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  const incomeBracket = student.income_bracket == null || student.income_bracket === 11 ? "정보 없음" : `${student.income_bracket}구간`;
  const scholarshipHistory = student.scholarship_history == null
    ? "미입력"
    : student.scholarship_history.length
      ? student.scholarship_history.map((item) => `${item.scholarship_name} (${item.semester})`).join(", ")
      : "수혜 이력 없음";
  return (
    <ProfileSection number={2} title="경제 상황·기존 지원" icon={WalletCards} variant={variant}>
      <ProfileField label="학자금 지원구간" value={incomeBracket} variant={variant} />
      <ProfileField label="기존 장학금 수혜 정보" value={scholarshipHistory} variant={variant} className={variant === "full" ? "sm:col-span-2" : undefined} />
    </ProfileSection>
  );
}

export function RegionProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  return (
    <ProfileSection number={3} title="지역·기본 자격" icon={MapPin} variant={variant}>
      <ProfileField label="국적" value={displayValue(student.nationality)} variant={variant} />
      <ProfileField label="출신 지역" value={displayValue(student.hometown_region)} variant={variant} />
      <ProfileField label="현재 거주 지역" value={displayValue(student.residence_region)} variant={variant} />
      <ProfileField label="주거 형태" value={displayValue(student.housing_type)} variant={variant} />
    </ProfileSection>
  );
}

export function SpecialStatusProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  const specialStatus = student.special_status == null ? "미입력" : student.special_status.length ? student.special_status.join(", ") : "해당 없음";
  return (
    <ProfileSection number={4} title="특수 자격" icon={House} variant={variant}>
      <ProfileField label="해당 항목" value={specialStatus} variant={variant} />
    </ProfileSection>
  );
}

export function ActivityProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  const activities = student.activities == null ? "미입력" : student.activities.length ? student.activities.join(", ") : "해당 없음";
  return (
    <ProfileSection number={5} title="취업·재직·활동" icon={BriefcaseBusiness} variant={variant}>
      <ProfileField label="재직 여부" value={formatBoolean(student.employed, "재직", "미재직")} variant={variant} />
      <ProfileField label="봉사활동 시간" value={formatNumber(student.volunteer_hours, "시간")} variant={variant} />
      <ProfileField label="교내외 활동" value={activities} variant={variant} />
    </ProfileSection>
  );
}

/** 마감 알림 메일을 받는 주소. 챗봇 등 요약 화면(compact)에는 넣지 않는다 (판정에 쓰지 않는 개인정보) */
export function ContactProfileSection({ student, variant = "full" }: StudentProfileSectionProps) {
  return (
    <ProfileSection number={6} title="연락처·알림" icon={Mail} variant={variant}>
      <ProfileField label="이메일" value={displayValue(student.email)} variant={variant} />
      <ProfileField
        label="마감 알림 메일"
        value={student.email ? "알림을 켠 관심 공고의 마감 7일 전·1일 전에 보내요" : "이메일이 없어 알림함으로만 알려 드려요"}
        variant={variant}
      />
    </ProfileSection>
  );
}

export function ProfileSections({ student, variant = "full" }: StudentProfileSectionProps) {
  return (
    <div className={cn("grid", variant === "compact" ? "gap-3" : "gap-5")}>
      <AcademicProfileSection student={student} variant={variant} />
      <FinancialProfileSection student={student} variant={variant} />
      <RegionProfileSection student={student} variant={variant} />
      <SpecialStatusProfileSection student={student} variant={variant} />
      <ActivityProfileSection student={student} variant={variant} />
      {variant === "full" && <ContactProfileSection student={student} variant={variant} />}
    </div>
  );
}
