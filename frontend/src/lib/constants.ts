export const APP_NAME = "SSA";
export const APP_FULL_NAME = "SNOW Scholarship Assistant";
export const SELECTED_STUDENT_STORAGE_KEY = "ssa.demo.selected-student-id";

export const STATUS_LABELS = {
  eligible: "지원 가능",
  needs_check: "확인 필요",
  ineligible: "미충족",
} as const;

export type ScholarshipStatus = keyof typeof STATUS_LABELS;

export const STATUS_ORDER: ScholarshipStatus[] = ["eligible", "needs_check", "ineligible"];

export const SOURCE_LABELS = {
  internal: "교내 장학",
  external: "교외 장학",
} as const;

// 판정에서 비어 있던 학생 필드 → 화면 표시 이름
export const FIELD_LABELS: Record<string, string> = {
  enrollment_status: "학적",
  current_semester: "현재 학기",
  completed_semesters: "전체 이수학기",
  college: "단과대학",
  department: "학부·학과",
  majors: "전공",
  academic_fields: "전공 계열",
  gpa_prev: "직전 학기 평점",
  gpa_total: "전체 평점",
  prev_semester_credits: "직전 학기 이수 학점",
};
