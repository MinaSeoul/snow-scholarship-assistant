import type { components } from "./types";

export type StudentSummary = components["schemas"]["StudentSummary"];
export type StudentProfile = components["schemas"]["VirtualStudent"];

export class ApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError("서버에 연결할 수 없습니다. 네트워크 상태와 API 실행 여부를 확인해 주세요.");
  }

  if (!response.ok) {
    let detail = "요청을 처리하지 못했습니다.";
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {}
    throw new ApiError(detail, response.status);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("서버 응답을 읽을 수 없습니다.", response.status);
  }
}

export const mockPortalApi = {
  listStudents: () => request<StudentSummary[]>("/mock-portal/students"),
  getStudent: (studentId: string) =>
    request<StudentProfile>(`/mock-portal/students/${encodeURIComponent(studentId)}`),
};

export type ScholarshipListResponse = components["schemas"]["ListResponse"];
export type ScholarshipListItem = components["schemas"]["ListItem"];

export type JudgeResult = components["schemas"]["JudgeResponse"];
export type ConditionResult = components["schemas"]["ConditionJudgment"];
export type DdayResult = components["schemas"]["DdayResponse"];

export const scholarshipApi = {
  judge: (studentId: string, scholarshipId: string) =>
    request<JudgeResult>(
      `/judge?student_id=${encodeURIComponent(studentId)}&scholarship_id=${encodeURIComponent(scholarshipId)}`,
    ),
  dday: (scholarshipId: string) =>
    request<DdayResult>(`/dday?scholarship_id=${encodeURIComponent(scholarshipId)}`),
  list: (studentId: string) =>
    request<ScholarshipListResponse>(`/list?student_id=${encodeURIComponent(studentId)}`),
};
