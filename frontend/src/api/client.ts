import type { PrepInfo } from "@/components/admin/PrepEditor";
import type { components, operations } from "./types";
import { FIELD_LABELS } from "@/lib/constants";
import { getAdminToken, saveAdminSession } from "@/lib/admin/session";
import { setServerWaking } from "@/lib/serverWake";
import type { AdminRecord, EditableFields, ReviewState, ReviewTab } from "@/lib/admin/store";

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
  const fragment = page && !/\.hwpx?$/i.test(filename) ? `#page=${page}` : "";
  return `${API_BASE_URL}/scholarships/${encodeURIComponent(scholarshipId)}/files/${encodeURIComponent(filename)}${query}${fragment}`;
}

export function attachmentUrl(
  scholarship: { id: string; attachments?: { name: string; available: boolean }[] },
  file: string | null | undefined,
  page?: number | string | null,
  download = false,
): string | null {
  if (!file) return null;
  const name = file.split("/").pop();
  if (scholarship.attachments && !scholarship.attachments.some((a) => a.name === name && a.available)) return null;
  return scholarshipFileUrl(scholarship.id, file, page, download);
}

/**
 * 서버 오류 detail → 화면 문구. 문자열, `{ message, issues: [{ field, message }] }`(/profile/import),
 * FastAPI 검증 오류 목록(`[{ msg }]`)을 모두 받는다.
 */
function detailMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail || null;
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    return typeof first?.msg === "string" ? first.msg : null;
  }
  if (detail && typeof detail === "object") {
    const { message, issues } = detail as { message?: unknown; issues?: { field?: unknown; message?: unknown }[] };
    const parts = Array.isArray(issues)
      ? issues.flatMap((i) => {
          if (typeof i.message !== "string") return [];
          const field = typeof i.field === "string" ? FIELD_LABELS[i.field] ?? i.field : null;
          return [field ? `${field}: ${i.message}` : i.message];
        })
      : [];
    const head = typeof message === "string" ? message : null;
    return [head, ...parts].filter(Boolean).join(" · ") || null;
  }
  return null;
}

const WAKE_RETRY_DELAYS_MS = [3000, 6000, 10000];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 서버가 잠들어 있으면 첫 요청은 연결이 안 되거나 게이트웨이 오류로 끝난다. 읽기 요청(GET)은 잠시 뒤 몇 번 다시 시도하면서
 * 화면에 "서버를 깨우는 중" 안내를 보여 준다. 쓰기·AI 요청(POST 등)은 같은 요청이 두 번 처리될 수 있어서 다시 시도하지 않는다.
 */
async function fetchWithWake(url: string, init: RequestInit): Promise<Response> {
  const isRead = (init.method ?? "GET").toUpperCase() === "GET";
  const attempts = isRead ? WAKE_RETRY_DELAYS_MS.length + 1 : 1;
  try {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await fetch(url, init);
        const gateway = response.status === 502 || response.status === 503 || response.status === 504;
        const fromApi = (response.headers.get("content-type") ?? "").includes("application/json");
        if (!(gateway && !fromApi && attempt < attempts - 1)) return response; // 우리 서버의 JSON 오류는 그대로 돌려준다
      } catch (error) {
        if (attempt >= attempts - 1 || init.signal?.aborted) throw error;
      }
      setServerWaking(true);
      await sleep(WAKE_RETRY_DELAYS_MS[attempt]);
    }
    throw new Error("unreachable");
  } finally {
    setServerWaking(false);
  }
}

/** 앱을 열 때 서버를 미리 깨워 둔다. 결과는 쓰지 않는다. */
export function warmUpServer(): void {
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => setServerWaking(true), 3000);
  void fetch(`${API_BASE_URL}/health`)
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(timer);
      timer = undefined;
      setServerWaking(false);
    });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetchWithWake(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError("서버에 연결할 수 없습니다. 네트워크 상태와 API 실행 여부를 확인해 주세요.");
  }

  if (!response.ok) {
    let detail = "요청을 처리하지 못했습니다.";
    try {
      const body = (await response.json()) as { detail?: unknown };
      detail = detailMessage(body.detail) ?? detail;
    } catch {}
    const retryAfter = Number.parseInt(response.headers.get("Retry-After") ?? "", 10);
    throw new ApiError(detail, response.status, Number.isNaN(retryAfter) ? undefined : retryAfter);
  }

  if (response.status === 204) return undefined as T; // 본문이 없는 성공 응답 (예: 삭제)

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("서버 응답을 읽을 수 없습니다.", response.status);
  }
}

export type PortalRecord = components["schemas"]["PortalRecord"];
export type ProfileImportResponse = components["schemas"]["ImportResponse"];
export type ConsentStatus = components["schemas"]["ConsentResponse"];
/** 동의 팝업에 보여 줄 약관 부분 (ConsentStatus도 같은 필드를 가진다) */
export type ConsentTerms = Pick<ConsentStatus, "terms_version" | "purposes" | "items">;
export type ProfileEdits = components["schemas"]["ProfileEditsResponse"];

export const profileApi = {
  /** 포털 항목 → 프로필 변환. 서버는 아무것도 저장하지 않고 변환 결과만 돌려준다 */
  import: (consent: boolean, record?: PortalRecord) =>
    request<ProfileImportResponse>("/profile/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(consent ? { consent, record } : { consent }),
    }),
  /** 개인정보 활용 동의 여부 (지금 약관 버전에 동의했으면 consented: true) */
  consent: (studentId: string) =>
    request<ConsentStatus>(`/profile/consent?student_id=${encodeURIComponent(studentId)}`),
  agree: (studentId: string) =>
    request<ConsentStatus>(`/profile/consent?student_id=${encodeURIComponent(studentId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agree: true }),
    }),
  /** 항목별 출처(포털 연동·SSA 직접 입력)와 직접 입력을 반영한 프로필 */
  edits: (studentId: string) =>
    request<ProfileEdits>(`/profile/edits?student_id=${encodeURIComponent(studentId)}`),
  /** SSA 직접 입력 항목만 저장한다. 포털 연동 항목을 보내면 서버가 403으로 거절한다 */
  saveEdits: (studentId: string, changes: Record<string, unknown>) =>
    request<ProfileEdits>(`/profile/edits?student_id=${encodeURIComponent(studentId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changes }),
    }),
};

export const mockPortalApi = {
  listStudents: () => request<StudentSummary[]>("/mock-portal/students"),
  /** 가상 포털이 주는 포털 항목 (실제 포털과 같은 모양) */
  getRecord: (studentId: string) =>
    request<PortalRecord>(`/mock-portal/students/${encodeURIComponent(studentId)}/record`),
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
/** /list 필터·페이지 (page를 빼면 전체를 한 번에 받는다) */
export type ScholarshipListQuery = Omit<NonNullable<operations["read_list_list_get"]["parameters"]["query"]>, "student_id">;

function listQueryString(studentId: string, query: ScholarshipListQuery = {}): string {
  const params = new URLSearchParams({ student_id: studentId });
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return params.toString();
}
export type JudgeResult = components["schemas"]["JudgeResult"];
export type ConditionReason = components["schemas"]["ConditionReason"];
export type DdayResult = components["schemas"]["DdayResponse"];
export type DocumentsResult = components["schemas"]["DocumentsResponse"];
export type DocumentItem = components["schemas"]["DocumentItem"];
export type Attachment = components["schemas"]["Attachment"];
export type ExtraNote = components["schemas"]["ExtraNote"];
export type PostAward = components["schemas"]["PostAward"];
export type ScholarshipDetail = components["schemas"]["Scholarship"] &
  Partial<Pick<components["schemas"]["ScholarshipDetail"], "attachments" | "last_verified_at" | "changed_at">>;

export const scholarshipApi = {
  judge: (studentId: string, scholarshipId: string) =>
    request<JudgeResult>(
      `/judge?student_id=${encodeURIComponent(studentId)}&scholarship_id=${encodeURIComponent(scholarshipId)}`,
    ),
  /** 직접 확인 조건을 학생이 원문을 보고 확인한 결과를 저장하고 다시 판정한다. value null은 되돌리기 */
  setCheck: (studentId: string, scholarshipId: string, key: string, value: "met" | "unmet" | null) =>
    request<JudgeResult>("/judge/checks", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_id: studentId, scholarship_id: scholarshipId, key, value }),
    }),
  dday: (scholarshipId: string) =>
    request<DdayResult>(`/dday?scholarship_id=${encodeURIComponent(scholarshipId)}`),
  documents: (scholarshipId: string) =>
    request<DocumentsResult>(`/documents?scholarship_id=${encodeURIComponent(scholarshipId)}`),
  list: (studentId: string, query?: ScholarshipListQuery) =>
    request<ScholarshipListResponse>(`/list?${listQueryString(studentId, query)}`),
  get: (scholarshipId: string) =>
    request<ScholarshipDetail>(`/scholarships/${encodeURIComponent(scholarshipId)}`),
  /** 후보 장학금과 준비 서류 Markdown (기본: 미충족·마감 제외, AI 호출 없음) */
  exportMarkdown: (studentId: string) =>
    request<ExportResponse>(`/export?student_id=${encodeURIComponent(studentId)}`),
};

export type ExportResponse = components["schemas"]["ExportResponse"];

/** /scraps 응답 (서버 app/routers/scraps.py) */
export interface ScrapEntry {
  scholarship_id: string;
  scraped_at: string;
  alert_enabled: boolean;
  /** /list의 한 줄과 같은 모양. 공고를 더 볼 수 없으면 null */
  item: ScholarshipListItem | null;
}

export interface ScrapListResponse {
  student_id: string;
  count: number;
  items: ScrapEntry[];
}

export interface ScrapStateResponse {
  scholarship_id: string;
  scraped: boolean;
  scraped_at?: string | null;
  alert_enabled?: boolean | null;
}

function scrapPath(studentId: string, scholarshipId: string) {
  return `/scraps/${encodeURIComponent(scholarshipId)}?student_id=${encodeURIComponent(studentId)}`;
}

export const scrapApi = {
  list: (studentId: string) => request<ScrapListResponse>(`/scraps?student_id=${encodeURIComponent(studentId)}`),
  /** 저장. alert_enabled를 주면 마감 알림도 함께 바꾸고, 비우면 기존 값을 유지한다 */
  save: (studentId: string, scholarshipId: string, alertEnabled?: boolean) =>
    request<ScrapStateResponse>(scrapPath(studentId, scholarshipId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(alertEnabled === undefined ? {} : { alert_enabled: alertEnabled }),
    }),
  remove: (studentId: string, scholarshipId: string) =>
    request<ScrapStateResponse>(scrapPath(studentId, scholarshipId), { method: "DELETE" }),
};

/** /applications 응답 (서버 app/routers/applications.py): 나의 장학금 (지원중·수혜 여부) */
export type ApplicationStatus = "applying" | "awarded" | "not_awarded";

export interface ApplicationState {
  scholarship_id: string;
  /** applying(지원 준비 중) / awarded(수혜 확정) / not_awarded(미수혜). 지원하지 않았으면 null */
  status: ApplicationStatus | null;
  /** 마감 알림(D-7·D-1). 지원을 시작하면 켜짐 */
  alert_enabled: boolean;
  /** 관심 공고에서 옮겨 왔는지. 취소하면 관심 공고로 돌아간다 */
  from_scrap: boolean;
  applied_at: string | null;
  result_at: string | null;
  /** 수혜 금액(원). 학생이 적은 값 */
  amount: number | null;
  /** 수혜 여부를 묻기 시작하는 날 (YYYY-MM-DD) */
  ask_from: string | null;
  /** 지원 준비 중이고 물어볼 날이 지났으면 true */
  ask_due: boolean;
}

export interface ApplicationEntry extends ApplicationState {
  /** /list의 한 줄과 같은 모양. 공고를 더 볼 수 없으면 null */
  item: ScholarshipListItem | null;
}

export interface ApplicationListResponse {
  student_id: string;
  count: number;
  items: ApplicationEntry[];
}

export interface ApplicationPatch {
  alert_enabled?: boolean;
  status?: ApplicationStatus;
  amount?: number | null;
}

function applicationPath(studentId: string, scholarshipId: string) {
  return `/applications/${encodeURIComponent(scholarshipId)}?student_id=${encodeURIComponent(studentId)}`;
}

export const applicationApi = {
  list: (studentId: string) => request<ApplicationListResponse>(`/applications?student_id=${encodeURIComponent(studentId)}`),
  /** 지원 시작 (관심 공고에 있던 공고는 관심 공고에서 빠진다) */
  start: (studentId: string, scholarshipId: string) =>
    request<ApplicationState>(applicationPath(studentId, scholarshipId), { method: "PUT" }),
  update: (studentId: string, scholarshipId: string, patch: ApplicationPatch) =>
    request<ApplicationState>(applicationPath(studentId, scholarshipId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  /** 지원 취소 (관심 공고에서 왔으면 관심 공고로 되돌린다) */
  cancel: (studentId: string, scholarshipId: string) =>
    request<{ scholarship_id: string; restored_to_saved: boolean }>(applicationPath(studentId, scholarshipId), { method: "DELETE" }),
};

/** /notifications 응답 (서버 app/routers/notifications.py) */
export type NotificationKind =
  | "deadline_set"
  | "deadline_d7"
  | "deadline_d1"
  | "deadline_shortened"
  | "condition_changed"
  | "deadline_extended"
  | "info_changed"
  | "award_check";

export interface ServerNotification {
  id: number;
  /** 서버가 새 종류를 더할 수 있어서 string도 받는다 */
  kind: NotificationKind | (string & {});
  scholarship_id: string;
  title: string;
  /** 화면에 그대로 보여 줄 문구 (줄바꿈 포함) */
  body: string;
  created_at: string;
  read_at: string | null;
  data: Record<string, unknown>;
}

export interface NotificationListResponse {
  student_id: string;
  unread_count: number;
  items: ServerNotification[];
}

export const notificationApi = {
  list: (studentId: string, limit = 50) =>
    request<NotificationListResponse>(`/notifications?student_id=${encodeURIComponent(studentId)}&limit=${limit}`),
  markRead: (studentId: string, target: { ids: number[] } | { all: true }) =>
    request<{ unread_count: number }>("/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_id: studentId, ...target }),
    }),
};

export type HistoryResponse = components["schemas"]["HistoryResponse"];
export type HistoryRound = components["schemas"]["HistoryRound"];

export const historyApi = {
  get: (scholarshipId: string) =>
    request<HistoryResponse>(`/history?scholarship_id=${encodeURIComponent(scholarshipId)}`),
};

export interface AdminLoginResponse {
  token: string;
  admin_id: string;
  name: string;
  expires_at: number;
}

export interface AdminListItem {
  scholarship_id: string;
  name: string;
  source: ScholarshipDetail["source"];
  state: ReviewState;
  visible_to_students: boolean;
  has_draft: boolean;
  manual: boolean;
  saved_at: string | null;
  last_verified_at: string | null;
  changed_at: string | null;
  deadline_school: string | null;
  deadline_foundation: string | null;
  closed: boolean;
}

export interface AdminListResponse {
  count: number;
  counts: Record<ReviewState, number>;
  /** 알림 작업: pending(다시 시도 중), failed(5번 실패) */
  notification_jobs: Record<string, number>;
  items: AdminListItem[];
  /** 교내·교외·검색어 적용 후, 상태 필터 적용 전 상태별 개수 (상태 탭 숫자) */
  filtered_counts: Record<ReviewState, number>;
  /** 모든 조건 적용 후 공고 수 (페이지로 나누기 전) */
  total: number;
  /** page를 주지 않았으면 null */
  page: number | null;
  size: number | null;
  total_pages: number | null;
}

/** 검수 대기열 조건 (page를 빼면 전체를 한 번에 받는다) */
export interface AdminListQuery {
  state?: ReviewTab;
  source?: ScholarshipDetail["source"];
  period?: "open" | "closed";
  q?: string;
  page?: number;
  size?: number;
}

function adminListPath(query: AdminListQuery = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `/scholarships?${text}` : "/scholarships";
}

export interface AdminDetailResponse {
  /** 기본 공고 (관리자 수정 전 값). 승인본은 record.approved */
  scholarship: ScholarshipDetail;
  record: AdminRecord;
  attachments: Attachment[];
  manual: boolean;
  recipient_count: number;
}

export type ExtractResult = components["schemas"]["ExtractResult"];
export type ExtractedCondition = components["schemas"]["ExtractedCondition"];

export interface NewNotice {
  source: ScholarshipDetail["source"] | "";
  category: ScholarshipDetail["category"] | "";
  name: string;
  organization: string;
  amount: string;
  quota: string;
  recruit_start: string;
  deadline_school: string;
  deadline_foundation: string;
  announce_at: string;
  rolling: boolean;
  method: NonNullable<ScholarshipDetail["application"]>["method"];
  submit_url: string;
  source_url: string;
  recommendation: "" | "yes" | "no";
  recommendation_from: string;
  contact_email: string;
  contact_phone: string;
  notice_text: string;
  conditions: (Pick<ExtractedCondition, "type" | "text"> & Partial<Omit<ExtractedCondition, "check">>)[];
  documents: { name: string; required: boolean }[];
  forms: { name: string; required: boolean; file?: string | null; download_url?: string | null }[];
  prep: PrepInfo;
  group_id: string;
  posted_at: string;
  extra_notes: ExtraNote[];
  post_award: PostAward[] | null;
  publish: boolean;
}

export interface AdminGroup {
  group_id: string;
  name: string;
  rounds: number;
}

export interface Contact {
  email: string;
  label: string;
}

/** /admin/* 요청. 토큰을 붙이고, 401이면 로그아웃한다 */
async function adminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAdminToken();
  try {
    return await request<T>(`/admin${path}`, {
      ...init,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers },
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) saveAdminSession(null);
    throw e;
  }
}

function adminPost<T>(path: string, body?: unknown) {
  return adminRequest<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

const adminPath = (id: string) => `/scholarships/${encodeURIComponent(id)}`;

function filesForm(files: File[], payload?: NewNotice): FormData {
  const form = new FormData();
  if (payload) form.append("payload", JSON.stringify(payload));
  files.forEach((file) => form.append("files", file));
  return form;
}

async function downloadRecipients(id: string, name: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/admin${adminPath(id)}/recipients.csv`, {
    headers: { Authorization: `Bearer ${getAdminToken() ?? ""}` },
  });
  if (response.status === 401) saveAdminSession(null);
  if (!response.ok) throw new ApiError("수혜 학생 파일을 받지 못했어요.", response.status);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[\\/:*?"<>|]/g, "_").trim()}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function openAdminFile(id: string, file: Attachment): Promise<void> {
  const tab = file.inline ? window.open("", "_blank") : null;
  try {
    const response = await fetch(`${API_BASE_URL}/admin${adminPath(id)}/files/${encodeURIComponent(file.name)}`, {
      headers: { Authorization: `Bearer ${getAdminToken() ?? ""}` },
    });
    if (!response.ok) throw new ApiError("파일을 열지 못했어요.", response.status);
    const url = URL.createObjectURL(await response.blob());
    if (tab) tab.location.href = url;
    else {
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e instanceof ApiError ? e : new ApiError("파일을 열지 못했어요.");
  }
}

export type ExtractStep = "read" | "conditions" | "dates" | "body" | "post_award";

async function extractStream(path: string, body: FormData | undefined, onStep: (step: ExtractStep) => void, signal: AbortSignal): Promise<ExtractResult> {
  const token = getAdminToken();
  const lost = "연결이 끊겼어요. 다시 시도해 주세요.";
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/admin${path}`, { method: "POST", body, signal, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ApiError("서버에 연결할 수 없습니다. 네트워크 상태와 API 실행 여부를 확인해 주세요.");
  }
  if (response.status === 401) saveAdminSession(null);
  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { detail?: unknown };
    throw new ApiError(detailMessage(data.detail) ?? "공고를 읽지 못했어요.", response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const chunk = await reader.read().catch(() => {
      throw new ApiError(lost);
    });
    buffer += decoder.decode(chunk.value, { stream: !chunk.done });
    const rows = buffer.split("\n");
    buffer = rows.pop() ?? "";
    for (const row of rows) {
      const event = JSON.parse(row) as { step?: ExtractStep; result?: ExtractResult; error?: string };
      if (event.error) throw new ApiError(event.error);
      if (event.result) return event.result;
      if (event.step) onStep(event.step);
    }
    if (chunk.done) throw new ApiError(lost);
  }
}

export const adminApi = {
  register: (notice: NewNotice, files: File[]) =>
    adminRequest<AdminDetailResponse>("/scholarships", { method: "POST", body: filesForm(files, notice) }),
  extract: (noticeText: string, files: File[], onStep: (step: ExtractStep) => void, signal: AbortSignal, target = "") => {
    const body = filesForm(files);
    body.append("notice_text", noticeText);
    if (target) body.append("target", target);
    return extractStream("/extract/stream", body, onStep, signal);
  },
  extractSaved: (id: string, onStep: (step: ExtractStep) => void, signal: AbortSignal) =>
    extractStream(`${adminPath(id)}/extract/stream`, undefined, onStep, signal),
  uploadFiles: (id: string, files: File[]) =>
    adminRequest<AdminDetailResponse>(`${adminPath(id)}/files`, { method: "POST", body: filesForm(files) }),
  removeFile: (id: string, fileId: number) =>
    adminRequest<AdminDetailResponse>(`${adminPath(id)}/files/${fileId}`, { method: "DELETE" }),
  replaceFile: (id: string, name: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return adminRequest<AdminDetailResponse>(`${adminPath(id)}/files/${encodeURIComponent(name)}`, { method: "PUT", body: form });
  },
  openFile: openAdminFile,
  downloadRecipients,
  contacts: () => adminRequest<{ items: Contact[] }>("/contacts"),
  groups: () => adminRequest<{ items: AdminGroup[] }>("/groups"),
  login: (adminId: string, password: string) =>
    request<AdminLoginResponse>("/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_id: adminId, password }),
    }),
  list: (query?: AdminListQuery) => adminRequest<AdminListResponse>(adminListPath(query)),
  get: (id: string) => adminRequest<AdminDetailResponse>(adminPath(id)),
  saveDraft: (id: string, fields: EditableFields) =>
    adminRequest<AdminDetailResponse & { changed: boolean }>(`${adminPath(id)}/draft`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    }),
  approve: (id: string, fields?: EditableFields) => adminPost<AdminDetailResponse>(`${adminPath(id)}/approve`, { fields: fields ?? null }),
  flag: (id: string, note: string) => adminPost<AdminDetailResponse>(`${adminPath(id)}/flag`, { note }),
  discard: (id: string) => adminPost<AdminDetailResponse>(`${adminPath(id)}/discard`),
  remove: (id: string) => adminRequest<{ deleted: string }>(adminPath(id), { method: "DELETE" }),
  retryNotifications: () => adminPost<{ reset: number; done: number; failed: number; notifications: number }>("/notifications/retry"),
};

export type ChatTurn = components["schemas"]["ChatTurn"];
export type CounselRequest = components["schemas"]["CounselRequest"];
export type CounselResponse = components["schemas"]["CounselResponse"];
export type OverviewRequest = components["schemas"]["OverviewRequest"];
export type OverviewResponse = components["schemas"]["OverviewResponse"];
export type CheckSuggestion = components["schemas"]["CheckSuggestion"];

export const chatApi = {
  counsel: (body: CounselRequest) =>
    request<CounselResponse>("/chat/counsel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  /** 맞춤 목록·캘린더의 목록 상담 (내 장학금 전체) */
  overview: (body: OverviewRequest) =>
    request<OverviewResponse>("/chat/overview", {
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
/** 지원서 초안 작성 (마스터 자소서·경험 목록 기반). 서버가 근거 quote를 원문과 대조하고 글자 수를 센다 */
export type EssayDraftRequest = components["schemas"]["EssayDraftRequest"];
export type EssayDraftResponse = components["schemas"]["EssayDraftResponse"];
export type EssayDraftParagraph = components["schemas"]["EssayDraftParagraph"];
/** 평가 요소별 적합성 분석 (글을 쓰지 않음). 서버가 근거 quote를 원문과 대조한다 */
export type FitRequest = components["schemas"]["FitRequest"];
export type FitResponse = components["schemas"]["FitResponse"];
export type FitCriterion = components["schemas"]["FitCriterion"];
export type ExperienceFileResponse = components["schemas"]["ExperienceFileResponse"];

/** 한 창 대화(소재 찾기 + 초안 반영·수정). 코치가 답하고, 학생이 반영에 동의하거나 요청하면 서버가 초안을 이어 고친다 */
export type ChatRequest = components["schemas"]["ChatRequest"];
export type ChatResponse = components["schemas"]["ChatResponse"];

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
  /** 소재 찾기 대화 한 턴. 호출 1회(코치), 반영·수정이 있으면 +1회(초안), 약 6~20초. 편집기의 최신 글을 current_draft로 매번 보낸다 */
  chat: (body: ChatRequest) =>
    request<ChatResponse>("/feedback/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  /** 마스터 자소서·경험 목록으로 문항 하나의 초안을 쓴다. 호출 1~2회(분량 재시도), 약 5~12초. 화면에는 notice를 항상 함께 보여 줄 것 */
  draft: (body: EssayDraftRequest) =>
    request<EssayDraftResponse>("/feedback/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  /** 내 자료가 공고의 평가 요소마다 얼마나 받쳐 주는지. 호출 1회, 약 5~10초. 점수·합격 가능성은 말하지 않음 */
  fit: (body: FitRequest) =>
    request<FitResponse>("/feedback/fit", {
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

/** 프로필에 올려 두는 마스터 자소서·이력 자료 (서버 app/routers/profile_materials.py). 공고의 지원서 작성 화면이 불러와 쓴다. */
export type MasterEssayResponse = components["schemas"]["MasterEssayResponse"];
export type MasterItem = components["schemas"]["MasterItem"];
export type ExperienceEntry = components["schemas"]["ExperienceEntry"];
export type ExperienceListResponse = components["schemas"]["ExperienceListResponse"];

const studentQuery = (studentId: string) => `student_id=${encodeURIComponent(studentId)}`;
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const profileMaterialsApi = {
  master: (studentId: string) => request<MasterEssayResponse>(`/profile/master-essay?${studentQuery(studentId)}`),
  /** 항목 저장. 비우면 그 항목이 지워진다 (모든 항목은 선택) */
  saveMaster: (studentId: string, itemId: string, text: string) =>
    request<MasterItem>(`/profile/master-essay/${encodeURIComponent(itemId)}?${studentQuery(studentId)}`, json("PUT", { text })),
  files: (studentId: string) => request<ExperienceListResponse>(`/profile/experience-files?${studentQuery(studentId)}`),
  /** 이력 파일 올리기. 서버가 텍스트로 바꿔 저장하고 파일은 저장하지 않는다 */
  uploadFile: (studentId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ExperienceEntry>(`/profile/experience-files?${studentQuery(studentId)}`, { method: "POST", body: form });
  },
  /** 직접 입력·붙여넣기 (표는 서버가 한 줄씩 정리) */
  addText: (studentId: string, text: string, name?: string) =>
    request<ExperienceEntry>(`/profile/experience-files/text?${studentQuery(studentId)}`, json("POST", { text, name: name ?? null })),
  updateFile: (studentId: string, fileId: number, patch: { name?: string; text?: string }) =>
    request<ExperienceEntry>(`/profile/experience-files/${fileId}?${studentQuery(studentId)}`, json("PUT", patch)),
  removeFile: (studentId: string, fileId: number) =>
    request<void>(`/profile/experience-files/${fileId}?${studentQuery(studentId)}`, { method: "DELETE" }),
};
