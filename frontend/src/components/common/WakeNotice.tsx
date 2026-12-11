import { useServerWaking } from "@/lib/serverWake";

/** 서버가 깨어나는 동안 화면 위쪽에 띄우는 안내. 평소에는 아무것도 그리지 않는다. */
export function WakeNotice() {
  const waking = useServerWaking();
  if (!waking) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-50 bg-primary px-4 py-2 text-center text-sm text-white"
    >
      서버를 깨우는 중이에요. 처음 접속할 때는 최대 1분쯤 걸릴 수 있어요. 잠시만 기다려 주세요.
    </div>
  );
}
