import { createContext } from "react";
import type { StudentProfile } from "@/api/client";

export interface StudentContextValue {
  studentId: string | null;
  student: StudentProfile | null;
  portalSyncedAt: string | null;
  isLoading: boolean;
  error: string | null;
  selectStudent: (studentId: string) => Promise<StudentProfile>;
  clearStudent: () => void;
  reloadStudent: () => Promise<void>;
  /** 서버가 돌려준 최신 프로필로 바꾼다 (다시 불러오지 않아서 화면이 로딩으로 바뀌지 않는다) */
  replaceStudent: (profile: StudentProfile) => void;
}

export const StudentContext = createContext<StudentContextValue | undefined>(undefined);
