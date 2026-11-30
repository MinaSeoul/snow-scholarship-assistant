/**
 * 받은 뒤 지킬 것(수혜 후 조건): 장학금을 받은 뒤 재단과 지켜야 하는 약속.
 *
 * 공고 모델에 전용 필드가 아직 없어서(데이터 추출 · 백엔드 모델 추가 예정), 지금은 이미 있는 데이터에서 모은다.
 * - 중복 수혜 규정: duplicate_policy (허용 여부·메모·원문 근거)
 * - 행사·활동 의무: 자격 조건 중 수여식·재단 행사·연수·멘토링처럼 선발 뒤에 하는 일 (직접 확인 조건만)
 * 전용 필드 `post_award`가 생기면 그 값을 먼저 쓴다 (아래 PostAwardRaw 형식으로 요청).
 */
import type { ScholarshipDetail } from "@/api/client";
import { conditionValueText } from "@/lib/admin/store";

export type PostAwardKind = "activity" | "duplicate" | "grade" | "report" | "other";

export const POST_AWARD_KIND_LABELS: Record<PostAwardKind, string> = {
  activity: "행사·활동 참여",
  duplicate: "중복 수혜",
  grade: "성적 유지",
  report: "보고·제출",
  other: "기타",
};

export interface PostAwardItem {
  key: string;
  kind: PostAwardKind;
  title: string;
  detail?: string | null;
  evidence?: string | null;
  file?: string | null;
  page?: number | null;
  /** 어기면 지급액 반환·자격 정지 등 불이익이 있다고 공고에 적혀 있음 */
  penalty: boolean;
}

/** 서버에 요청할 전용 필드 형식 */
interface PostAwardRaw {
  kind: PostAwardKind;
  text: string;
  note?: string | null;
  evidence?: string | null;
  file?: string | null;
  page?: number | null;
}

const ACTIVITY = /(수여식|행사|연수|멘토링|재능기부|공헌|모임|훈련|법회|봉사)/;
const NOT_ACTIVITY = /어학연수/;
const PENALTY = /(환수|반환|반납|자격.{0,6}정지|불이익|취소)/;

/** "…참석 가능자" → "…참석": 선발 뒤 할 일로 읽히게 */
function asDuty(text: string): string {
  return text.replace(/\s*가능(한 자|자)?\s*$/, "").trim();
}

export function postAwardItems(s: ScholarshipDetail): PostAwardItem[] {
  const raw = (s as ScholarshipDetail & { post_award?: PostAwardRaw[] | null }).post_award;
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((r, i) => ({
      key: `raw-${i}`,
      kind: r.kind,
      title: r.text,
      detail: r.note,
      evidence: r.evidence,
      file: r.file,
      page: r.page,
      penalty: PENALTY.test(`${r.text} ${r.note ?? ""} ${r.evidence ?? ""}`),
    }));
  }

  const items: PostAwardItem[] = [];

  (s.conditions ?? []).forEach((c, i) => {
    if (c.type === "exclude" || c.judgeable) return;
    const text = conditionValueText(c.value) || c.evidence;
    if (!ACTIVITY.test(`${text} ${c.evidence}`) || NOT_ACTIVITY.test(text)) return;
    items.push({
      key: `condition-${i}`,
      kind: "activity",
      title: asDuty(text),
      detail: c.exception,
      evidence: c.evidence,
      file: c.file,
      page: c.page,
      penalty: PENALTY.test(c.evidence),
    });
  });

  const dp = s.duplicate_policy;
  if (dp && (dp.note || dp.allowed === false)) {
    items.push({
      key: "duplicate",
      kind: "duplicate",
      title:
        dp.allowed === false
          ? "받는 동안 다른 장학금과 중복으로 받을 수 없어요"
          : dp.allowed === true
            ? "다른 장학금과 중복으로 받을 수 있지만 조건이 있어요"
            : "다른 장학금을 함께 받을 때 규정이 있어요",
      detail: dp.note,
      evidence: dp.evidence,
      file: dp.file,
      page: dp.page,
      penalty: PENALTY.test(`${dp.note ?? ""} ${dp.evidence ?? ""}`),
    });
  }
  return items;
}
