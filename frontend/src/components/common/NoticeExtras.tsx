import type { ExtraNote } from "@/api/client";
import { DetailCard, DetailRow, DetailSection } from "./DetailParts";

export function ExtraNotesSection({ notes }: { notes?: ExtraNote[] | null }) {
  if (!notes || notes.length === 0) return null;
  return (
    <DetailSection title="기타 확인 사항" note="장학팀이 알려 주는 내용이에요">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {notes.map((note, i) => (
            <DetailRow key={i} label={note.kind}>
              <p className="text-wrap-ko whitespace-pre-line break-words text-sm leading-6 text-slate-800">{note.text}</p>
            </DetailRow>
          ))}
        </ul>
      </DetailCard>
    </DetailSection>
  );
}
