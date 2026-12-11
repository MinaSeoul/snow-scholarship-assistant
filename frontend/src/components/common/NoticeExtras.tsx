import type { ExtraNote } from "@/api/client";
import { cn } from "@/lib/utils";
import { Info } from "lucide-react";
import { DetailCard, DetailItem, DetailSection, ITEM_TEXT } from "./DetailParts";

export function ExtraNotesSection({ notes }: { notes?: ExtraNote[] | null }) {
  if (!notes || notes.length === 0) return null;
  return (
    <DetailSection title="기타 확인 사항" note="장학팀이 알려 주는 내용이에요">
      <DetailCard>
        <ul className="divide-y divide-slate-100">
          {notes.map((note, i) => (
            <DetailItem key={i} icon={<Info className="h-5 w-5" />} title={note.kind}>
              <p className={cn(ITEM_TEXT, "whitespace-pre-line break-words")}>{note.text}</p>
            </DetailItem>
          ))}
        </ul>
      </DetailCard>
    </DetailSection>
  );
}
