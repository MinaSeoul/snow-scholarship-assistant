/**
 * 공고 상세 AI 상담 대화를 이 브라우저(localStorage)에 둔다. 학생 × 공고별로 따로 저장한다.
 *
 * - 새로고침하거나 다른 화면에 갔다 와도 「새 상담」을 누르기 전까지 대화가 이어진다.
 * - 서버로 보내지 않는다. 다른 기기·브라우저에서는 보이지 않는다. (자소서 코치 대화와 같은 방식)
 * - 마지막 HISTORY_MAX(서버가 받는 history 최대 개수)개 턴만 둔다.
 * - 확인 버튼(충족해요 등)은 저장하지 않는다. 판정은 서버가 매번 다시 계산한다.
 */
import type { ChatTurn } from "@/api/client";

export const COUNSEL_HISTORY_MAX = 40; // 서버 ChatInput.history 최대 개수와 같게

const counselKey = (studentId: string, scholarshipId: string) => `ssa.counsel.v1.${studentId}.${scholarshipId}`;

function isTurn(value: unknown): value is ChatTurn {
  if (!value || typeof value !== "object") return false;
  const turn = value as Record<string, unknown>;
  return (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string" && turn.content.length > 0;
}

/** 저장된 대화. 없거나 깨졌거나 저장소를 쓸 수 없으면 빈 목록 */
export function loadCounsel(studentId: string, scholarshipId: string): ChatTurn[] {
  try {
    const raw = window.localStorage.getItem(counselKey(studentId, scholarshipId));
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(data)) return [];
    return data.filter(isTurn).slice(-COUNSEL_HISTORY_MAX);
  } catch {
    return [];
  }
}

/** 대화를 저장한다. 비어 있으면 저장본을 지운다(「새 상담」) */
export function saveCounsel(studentId: string, scholarshipId: string, turns: ChatTurn[]) {
  try {
    if (turns.length > 0) {
      window.localStorage.setItem(counselKey(studentId, scholarshipId), JSON.stringify(turns.slice(-COUNSEL_HISTORY_MAX)));
    } else {
      window.localStorage.removeItem(counselKey(studentId, scholarshipId));
    }
  } catch {
    // 저장 공간이 꽉 찼거나 저장소를 못 쓰는 경우(시크릿 모드 등): 대화는 화면에서 계속한다
  }
}
