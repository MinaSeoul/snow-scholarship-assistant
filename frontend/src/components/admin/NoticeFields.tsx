import type { ScholarshipDetail } from "@/api/client";
import { Field, INPUT } from "@/components/admin/FormParts";
import { CATEGORIES } from "@/components/common/ListFilters";

export type Method = NonNullable<NonNullable<ScholarshipDetail["application"]>["method"]>;
export type RecommendationNeed = "" | "yes" | "no";

export const SOURCE_LABELS: Record<ScholarshipDetail["source"], string> = { internal: "교내", external: "교외" };
export const METHOD_LABELS: Record<Method, string> = { online: "온라인 접수", email: "이메일 제출", visit: "방문 제출", foundation_site: "재단 홈페이지" };
export const RECOMMENDATION_LABELS: Record<RecommendationNeed, string> = { "": "", yes: "필요", no: "필요 없음" };

type Check = string | false | undefined;

export function SourceSelect({ value, onChange, check }: { value: ScholarshipDetail["source"] | ""; onChange: (value: ScholarshipDetail["source"]) => void; check?: Check }) {
  return (
    <Field label="구분" check={check} required>
      <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value as ScholarshipDetail["source"])}>
        <option value="" disabled>선택하세요</option>
        {Object.entries(SOURCE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Field>
  );
}

export function CategorySelect({ value, onChange, check }: { value: ScholarshipDetail["category"] | ""; onChange: (value: ScholarshipDetail["category"]) => void; check?: Check }) {
  return (
    <Field label="유형" check={check} required>
      <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value as ScholarshipDetail["category"])}>
        <option value="" disabled>선택하세요</option>
        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
    </Field>
  );
}

export function MethodSelect({ value, onChange, check }: { value: Method | "" | null | undefined; onChange: (value: Method | null) => void; check?: Check }) {
  return (
    <Field label="제출 방법" check={check}>
      <select className={INPUT} value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as Method | null)}>
        <option value="">선택 안 함</option>
        {Object.entries(METHOD_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Field>
  );
}

export function RecommendationFields({ need, from, onNeed, onFrom, check }: { need: RecommendationNeed; from: string; onNeed: (value: RecommendationNeed) => void; onFrom: (value: string) => void; check?: Check }) {
  return (
    <>
      <Field label="추천서" check={check}>
        <select className={INPUT} value={need} onChange={(e) => onNeed(e.target.value as RecommendationNeed)}>
          <option value="">문의 필요</option>
          <option value="yes">필요</option>
          <option value="no">필요 없음</option>
        </select>
      </Field>
      <Field label="추천인">
        <input className={INPUT} maxLength={100} value={need === "yes" ? from : ""} disabled={need !== "yes"} onChange={(e) => onFrom(e.target.value)} placeholder={need === "yes" ? "예: 지도교수" : ""} />
      </Field>
    </>
  );
}
