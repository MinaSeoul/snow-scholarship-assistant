import type { components } from "./types";

export type StudentSummary = components["schemas"]["StudentSummary"];
export type StudentProfile = components["schemas"]["VirtualStudent"];

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    /** 429일 때 서버가 Retry-After 헤더로 알려 준 기다릴 초 */
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000").replace(/\/$/, "");

export function scholarshipFileUrl(scholarshipId: string, file: string, page?: number | string | null, download = false): string {
  const filename = file.split("/").pop() ?? file;
  const query = download ? "?download=true" : "";
  const fragment = page ? `#page=${page}` : "";
  return `${API_BASE_URL}/scholarships/${encodeURIComponent(scholarshipId)}/files/${encodeURIComponent(filename)}${query}${fragment}`;
}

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
    const retryAfter = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
    throw new ApiError(detail, response.status, Number.isNaN(retryAfter) ? undefined : retryAfter);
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
  login: (studentId: string, password: string) =>
    request<components["schemas"]["MockPortalLoginResponse"]>("/mock-portal/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_id: studentId, password }),
    }),
};

export type ScholarshipListResponse = components["schemas"]["ListResponse"];
export type ScholarshipListItem = components["schemas"]["ListItem"];

export type JudgeResult = components["schemas"]["JudgeResult"];
export type ConditionReason = components["schemas"]["ConditionReason"];
export type DdayResult = components["schemas"]["DdayResponse"];
export type DocumentsResult = components["schemas"]["DocumentsResponse"];
export type DocumentItem = components["schemas"]["DocumentItem"];
export type ScholarshipDetail = components["schemas"]["Scholarship"];

export const scholarshipApi = {
  judge: (studentId: string, scholarshipId: string) =>
    request<JudgeResult>(
      `/judge?student_id=${encodeURIComponent(studentId)}&scholarship_id=${encodeURIComponent(scholarshipId)}`,
    ),
  dday: (scholarshipId: string) =>
    request<DdayResult>(`/dday?scholarship_id=${encodeURIComponent(scholarshipId)}`),
  documents: (scholarshipId: string) =>
    request<DocumentsResult>(`/documents?scholarship_id=${encodeURIComponent(scholarshipId)}`),
  list: (studentId: string) =>
    request<ScholarshipListResponse>(`/list?student_id=${encodeURIComponent(studentId)}`),
  get: (scholarshipId: string) =>
    request<ScholarshipDetail>(`/scholarships/${encodeURIComponent(scholarshipId)}`),
  /** 후보 장학금과 준비 서류 Markdown (기본: 미충족·마감 제외, AI 호출 없음) */
  exportMarkdown: (studentId: string) =>
    request<ExportResponse>(`/export?student_id=${encodeURIComponent(studentId)}`),
};

export type ExportResponse = components["schemas"]["ExportResponse"];

export type HistoryResponse = components["schemas"]["HistoryResponse"];
export type HistoryRound = components["schemas"]["HistoryRound"];

export const historyApi = {
  get: (scholarshipId: string) =>
    request<HistoryResponse>(`/history?scholarship_id=${encodeURIComponent(scholarshipId)}`),
};

/**
 * 관리자 화면용 조회. 서버에 공고 전체 목록 API가 아직 없어서, 지금은 /list(검수 완료 공고만)로
 * 아이디를 모은 뒤 공고를 하나씩 불러온다. 관리자 API(GET /admin/scholarships)가 생기면 바꾼다.
 */
export const adminApi = {
  listScholarships: async (): Promise<ScholarshipDetail[]> => {
    const { items } = await scholarshipApi.list("VS-0001");
    return Promise.all(items.map((item) => scholarshipApi.get(item.scholarship_id)));
  },
  getScholarship: (scholarshipId: string) => scholarshipApi.get(scholarshipId),
};

export type ChatTurn = components["schemas"]["ChatTurn"];
export type CounselRequest = components["schemas"]["CounselRequest"];
export type CounselResponse = components["schemas"]["CounselResponse"];

export const chatApi = {
  counsel: (body: CounselRequest) =>
    request<CounselResponse>("/chat/counsel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
};

export type ReviewRequest = components["schemas"]["ReviewRequest"];
export type ReviewResponse = components["schemas"]["ReviewResponse"];
export type CriterionFeedback = components["schemas"]["CriterionFeedback"];
export type CoachRequest = components["schemas"]["CoachRequest"];
export type CoachResponse = components["schemas"]["CoachResponse"];
export type ExperienceFileResponse = components["schemas"]["ExperienceFileResponse"];

/** 지원서 초안 점검·소재 찾기. 초안과 대화는 서버에 저장하지 않아요. */
export const feedbackApi = {
  review: (body: ReviewRequest) =>
    request<ReviewResponse>("/feedback/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  coach: (body: CoachRequest) =>
    request<CoachResponse>("/feedback/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  /** 경험 목록 파일(.xlsx·.csv·.md·.txt·.docx·.pdf)을 텍스트로. AI 호출 없음, 파일은 저장하지 않음 */
  convertExperiences: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ExperienceFileResponse>("/feedback/experiences/convert", { method: "POST", body: form });
  },
};
