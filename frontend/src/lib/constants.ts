export const APP_NAME = "SSA";
export const APP_FULL_NAME = "SNOW Scholarship Assistant";
export const SELECTED_STUDENT_STORAGE_KEY = "ssa.demo.selected-student-id";

export const STATUS_LABELS = {
  eligible: "조건 충족",
  needs_check: "확인 필요",
  ineligible: "미충족",
} as const;

export type ScholarshipStatus = keyof typeof STATUS_LABELS;

export const STATUS_ORDER: ScholarshipStatus[] = ["eligible", "needs_check", "ineligible"];

/**
 * 화면 탭·필터에 보이는지. 공고마다 사람이 원문을 봐야 하는 조건이 있어서 "조건 충족"(eligible)은
 * 사실상 0건이다. 0건이면 탭·필터에서 숨기고, 혹시 생기면 그때만 보인다.
 */
export function isStatusVisible(status: ScholarshipStatus, count: number): boolean {
  return status !== "eligible" || count > 0;
}

export const SOURCE_LABELS = {
  internal: "교내 장학",
  external: "교외 장학",
} as const;

// 판정에서 비어 있던 학생 필드 → 화면 표시 이름
export const FIELD_LABELS: Record<string, string> = {
  degree: "학위 과정",
  enrollment_status: "학적",
  current_year: "현재 학년",
  current_semester: "현재 학기",
  completed_semesters: "전체 이수학기",
  college: "단과대학",
  department: "학부·학과",
  majors: "전공",
  academic_fields: "전공 계열",
  gpa_prev: "직전 학기 평점",
  gpa_total: "전체 평점",
  gpa_prev_43: "직전 학기 평점(4.3 만점)",
  gpa_total_43: "전체 평점(4.3 만점)",
  prev_semester_credits: "직전 학기 이수 학점",
  current_semester_credits: "이번 학기 수강 학점",
  is_graduating_semester: "졸업학기 여부",
  admission_type: "입학 유형",
  program_length_years: "수업연한",
  nationality: "국적",
  income_bracket: "학자금 지원구간",
  residence_region: "현재 거주 지역",
  hometown_region: "출신 지역",
  special_status: "특수 자격",
  activities: "교내외 활동",
  volunteer_hours: "봉사활동 시간",
  employed: "재직 여부",
};
