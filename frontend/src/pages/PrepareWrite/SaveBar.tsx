import { Check, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** 마스터 자소서 칸과 같은 아랫줄: 왼쪽에 글자 수, 오른쪽에 저장 버튼.
 *  작성 내용은 입력이 멈추면 자동저장되고, 저장 버튼은 그 자리에서 바로 저장한다. */
/** forceEnabled: 저장할 변경이 없어도 버튼을 눌러 볼 수 있게 한다(저장과 함께 다른 일을 할 때) */
export function SaveBar({ count, saving, onSave, note, className = "", forceEnabled = false }: { count: ReactNode; saving: boolean; onSave: () => void; note?: ReactNode; className?: string; forceEnabled?: boolean }) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <span className="text-xs tabular-nums text-ink-muted">{count}</span>
      <div className="flex items-center gap-2">
        {note}
        {!saving && <span className="flex items-center gap-1 text-xs text-ink-muted"><Check className="h-3.5 w-3.5" />저장됨</span>}
        <Button type="button" className="h-8 px-3.5 text-[13px]" disabled={!saving && !forceEnabled} onClick={onSave}>
          {saving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}저장
        </Button>
      </div>
    </div>
  );
}
