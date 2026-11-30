/**
 * 관리자 진입 상태 (시연용). 서버 관리자 계정(백엔드)이 생기면 로그인 API 응답으로 바꾼다.
 * 학생 선택(StudentProvider)과는 따로 저장해서, 관리자 화면과 학생 화면을 오가며 시연할 수 있다.
 */
import { useSyncExternalStore } from "react";

const KEY = "ssa.demo.admin";

/**
 * 시연용 관리자 계정. 브라우저에서 비교하는 값이라 실제 보안 수단이 아니다.
 * 서버 관리자 로그인(POST /admin/login)이 생기면 그 API로 바꾼다.
 */
export const DEMO_ADMIN_ID = "AD-0001";
const DEMO_ADMIN_PASSWORD = "snow";

export function checkAdminLogin(adminId: string, password: string): boolean {
  return adminId.trim().toUpperCase() === DEMO_ADMIN_ID && password === DEMO_ADMIN_PASSWORD;
}

const EVENT = "ssa:admin-session-changed";

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function write(on: boolean) {
  try {
    if (on) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
  }
  window.dispatchEvent(new CustomEvent(EVENT));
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
  const isAdmin = useSyncExternalStore(subscribe, read);
  return { isAdmin, enterAdmin: () => write(true), leaveAdmin: () => write(false) };
}
