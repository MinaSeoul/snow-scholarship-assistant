import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { mockPortalApi, type StudentProfile } from "@/api/client";
import { SELECTED_STUDENT_STORAGE_KEY } from "@/lib/constants";
import { StudentContext } from "./student-context";

function readStoredId() {
  return window.localStorage.getItem(SELECTED_STUDENT_STORAGE_KEY);
}

export function StudentProvider({ children }: { children: ReactNode }) {
  const [studentId, setStudentId] = useState<string | null>(readStoredId);
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(studentId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (id: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const profile = await mockPortalApi.getStudent(id);
      setStudent(profile);
      setStudentId(id);
      window.localStorage.setItem(SELECTED_STUDENT_STORAGE_KEY, id);
      return profile;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "학생 정보를 불러오지 못했습니다.";
      setError(message);
      setStudent(null);
      setStudentId(null);
      window.localStorage.removeItem(SELECTED_STUDENT_STORAGE_KEY);
      throw caught;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!studentId || student) return;
    void load(studentId).catch(() => undefined);
  }, [load, student, studentId]);

  const selectStudent = useCallback((id: string) => load(id), [load]);
  const clearStudent = useCallback(() => {
    window.localStorage.removeItem(SELECTED_STUDENT_STORAGE_KEY);
    setStudentId(null);
    setStudent(null);
    setError(null);
    setIsLoading(false);
  }, []);
  const reloadStudent = useCallback(async () => {
    if (studentId) await load(studentId);
  }, [load, studentId]);

  const replaceStudent = useCallback((profile: StudentProfile) => {
    setStudent((current) => (current && current.student_id === profile.student_id ? profile : current));
  }, []);

  const value = useMemo(
    () => ({ studentId, student, isLoading, error, selectStudent, clearStudent, reloadStudent, replaceStudent }),
    [studentId, student, isLoading, error, selectStudent, clearStudent, reloadStudent, replaceStudent],
  );
  return <StudentContext.Provider value={value}>{children}</StudentContext.Provider>;
}
