/**
 * 개인정보 활용 동의 팝업 (계정마다 최초 1회).
 *
 * 로그인을 누르면 아이디·비밀번호를 확인한 뒤, 그 계정의 동의 기록이 없거나 약관 버전이 바뀌었을 때 띄운다.
 * 내용을 끝까지 내려야 동의 체크를 할 수 있고, 동의해야 들어간다. 동의 기록은 서버에 계정별로 남는다.
 */
import { ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ConsentTerms } from "@/api/client";
import { Button } from "@/components/ui/button";

interface ConsentDialogProps {
  studentId: string;
  terms: ConsentTerms;
  /** 이전 약관 버전에 동의했던 계정 (약관이 바뀌어 다시 받는 경우) */
  renewal?: boolean;
  /** 동의를 저장하고 학생 정보를 불러오는 중 */
  busy?: boolean;
  onAgree: () => void;
  onDecline: () => void;
}

export function ConsentDialog({ studentId, terms, renewal = false, busy = false, onAgree, onDecline }: ConsentDialogProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [readToEnd, setReadToEnd] = useState(false);
  const [checked, setChecked] = useState(false);

  // 내용이 짧아 스크롤이 없으면 처음부터 끝까지 읽은 것으로 본다
  function checkScrolled() {
    const el = bodyRef.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReadToEnd(true);
  }
  useEffect(() => {
    checkScrolled();
    dialogRef.current?.focus();
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // 팝업 뒤 화면이 스크롤되지 않게
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-dialog-title"
        aria-describedby="consent-dialog-desc"
        tabIndex={-1}
        onKeyDown={(event) => { if (event.key === "Escape" && !busy) onDecline(); }}
        className="flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        <div className="flex items-start gap-3 border-b px-6 py-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-primary"><ShieldCheck className="h-5 w-5" /></span>
          <div className="flex-1">
            <p className="text-xs font-bold text-primary">{studentId}</p>
            <h2 id="consent-dialog-title" className="text-lg font-extrabold text-slate-800">개인정보 활용 동의</h2>
            <p id="consent-dialog-desc" className="mt-1 text-sm text-slate-500">
              {renewal ? "동의 내용이 바뀌어서 한 번 더 확인할게요." : "이 계정으로 처음 로그인할 때 한 번만 받아요."} 동의해야 로그인할 수 있어요.
            </p>
          </div>
          <button type="button" onClick={onDecline} disabled={busy} aria-label="닫기 (동의하지 않음)" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-purple-100 hover:text-slate-600 disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div ref={bodyRef} onScroll={checkScrolled} className="min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm leading-6 text-slate-700">
          <p>SSA는 가상 포털에서 불러온 학생 정보를 아래 목적으로만 활용해요.</p>
          <h3 className="mt-4 font-bold text-slate-800">1. 수집·활용 목적</h3>
          <ul className="mt-2 space-y-2">
            {terms.purposes.map((purpose) => (
              <li key={purpose} className="flex gap-2">
                <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span>{purpose}</span>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 font-bold text-slate-800">2. 활용하는 정보</h3>
          <p className="mt-1">{terms.items.join(" · ")}</p>
          <h3 className="mt-4 font-bold text-slate-800">3. 동의 기록</h3>
          <p className="mt-1">
            동의 시각과 약관 버전을 이 계정에 기록해요. 다음 로그인부터는 이 창을 띄우지 않고, 약관 내용이 바뀌면 다시 동의를 받아요.
            같은 기기라도 다른 계정으로 로그인하면 그 계정의 동의를 따로 받아요.
          </p>
          <h3 className="mt-4 font-bold text-slate-800">4. 동의하지 않을 권리</h3>
          <p className="mt-1">동의하지 않을 수 있어요. 다만 동의하지 않으면 학생 정보를 쓰는 맞춤 장학금 추천을 이용할 수 없어요.</p>
          <p className="mt-4 text-xs text-slate-400">약관 버전 {terms.terms_version} · 실제 숙명포털 계정과 연결되지 않는 시연용 화면이에요.</p>
        </div>

        <div className="space-y-3 border-t bg-slate-50/70 px-6 py-4">
          <label className={readToEnd ? "flex cursor-pointer items-start gap-3 text-sm text-slate-700" : "flex cursor-not-allowed items-start gap-3 text-sm text-slate-400"}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300" checked={checked} disabled={!readToEnd} onChange={(event) => setChecked(event.target.checked)} />
            <span>위 내용을 읽었고, 학적·성적·경제·자격·장학 정보를 활용하는 데 동의합니다.{!readToEnd && " (내용을 끝까지 내려 주세요)"}</span>
          </label>
          <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
            <Button type="button" variant="outline" onClick={onDecline} disabled={busy}>동의하지 않음</Button>
            <Button type="button" className="bg-[var(--sm-royal-blue)] hover:bg-[var(--sm-royal-blue-deep)]" disabled={!checked || busy} onClick={onAgree}>
              {busy ? "학생 정보 연동 중..." : "동의하고 로그인하기"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
