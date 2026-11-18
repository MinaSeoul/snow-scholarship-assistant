import { createContext } from "react";
import type { StudentProfile } from "@/api/client";

export interface StudentContextValue {
  studentId: string | null;
  student: StudentProfile | null;
  isLoading: boolean;
  error: string | null;
  selectStudent: (studentId: string) => Promise<StudentProfile>;
  clearStudent: () => void;
  reloadStudent: () => Promise<void>;
}

export const StudentContext = createContext<StudentContextValue | undefined>(undefined);
