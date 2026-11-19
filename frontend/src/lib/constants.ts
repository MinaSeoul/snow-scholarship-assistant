export const APP_NAME = "SSA";
export const APP_FULL_NAME = "SNOW Scholarship Assistant";
export const SELECTED_STUDENT_STORAGE_KEY = "ssa.demo.selected-student-id";

export const STATUS_LABELS = {
  eligible: "지원 가능",
  needs_check: "확인 필요",
  ineligible: "미충족",
} as const;

export type ScholarshipStatus = keyof typeof STATUS_LABELS;
