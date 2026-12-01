/**
 * 관리자 로그인 상태. 서버 `POST /admin/login`이 준 토큰을 이 브라우저에 두고 `/admin/*` 요청에 붙인다.
 * 학생 선택(StudentProvider)과는 따로 저장해서, 관리자 화면과 학생 화면을 오가며 시연할 수 있다.
 * 토큰은 12시간 뒤 만료되고, 서버가 401을 돌려주면 로그아웃한다.
 */
import { useSyncExternalStore } from "react";

const KEY = "ssa.admin.session.v1";
const EVENT = "ssa:admin-session-changed";

export const ADMIN_ID_PLACEHOLDER = "AD-0001";

export interface AdminSession {
  token: string;
  admin_id: string;
  name: string;
  /** 만료 시각 (epoch 초) */
  expires_at: number;
}

let cache: { raw: string | null; value: AdminSession | null } = { raw: null, value: null };

function readSession(): AdminSession | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw !== cache.raw) {
    let value: AdminSession | null = null;
    try {
      const parsed = raw ? (JSON.parse(raw) as AdminSession) : null;
      if (parsed && typeof parsed.token === "string" && typeof parsed.expires_at === "number") value = parsed;
    } catch {
      value = null;
    }
    cache = { raw, value };
  }
  const session = cache.value;
  return session && session.expires_at * 1000 > Date.now() ? session : null;
}

export function saveAdminSession(session: AdminSession | null) {
  try {
    if (session) window.localStorage.setItem(KEY, JSON.stringify(session));
    else window.localStorage.removeItem(KEY);
  } catch {
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function getAdminToken(): string | null {
  return readSession()?.token ?? null;
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useAdminSession() {
  const session = useSyncExternalStore(subscribe, readSession);
  return { isAdmin: session !== null, session, leaveAdmin: () => saveAdminSession(null) };
}
