import { useSyncExternalStore } from "react";

/**
 * 서버가 잠들어 있다가 깨어나는 동안(Render 무료·유휴 서버는 첫 요청에 30초~1분 걸려요) 화면에 안내를 보여 주기 위한 상태.
 * api/client.ts가 요청이 실패해 다시 시도하는 동안 켜고, 성공하면 끈다.
 */
let waking = false;
const listeners = new Set<() => void>();

export function setServerWaking(value: boolean): void {
  if (waking === value) return;
  waking = value;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useServerWaking(): boolean {
  return useSyncExternalStore(subscribe, () => waking, () => false);
}
