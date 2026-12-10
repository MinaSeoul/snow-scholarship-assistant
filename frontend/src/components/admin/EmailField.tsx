import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { adminApi, type Contact } from "@/api/client";
import { isEmail, suggestEmails } from "@/lib/admin/email";
import { cn } from "@/lib/utils";
import { CheckBadge, INPUT } from "./FormParts";

export function EmailField({ label, value, check, onChange }: {
  label: string;
  value: string;
  check?: string | false;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    let alive = true;
    adminApi.contacts().then((res) => alive && setContacts(res.items)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const email = value.trim().toLowerCase();
  const suggestions = open ? suggestEmails(value, contacts) : [];

  function pick(next: string) {
    onChange(next);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || suggestions.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : suggestions.length + (i < 0 ? 0 : -1))) % suggestions.length);
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(suggestions[active].email);
    } else if (e.key === "Escape") setOpen(false);
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-bold text-slate-600">{label}<CheckBadge text={check} /></label>
      <div className="relative">
        <input
          id={id}
          type="email"
          autoComplete="off"
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={active >= 0 && suggestions.length > 0 ? `${id}-${active}` : undefined}
          className={INPUT}
          value={value}
          placeholder="아이디나 부서 이름을 입력하세요"
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
        />
        {suggestions.length > 0 && (
          <ul id={`${id}-list`} role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border bg-white shadow-lg">
            {suggestions.map((s, i) => (
              <li
                key={s.email}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(s.email);
                }}
                className={cn("cursor-pointer px-3 py-2 text-sm hover:bg-brand-soft", i === active && "bg-brand-soft")}
              >
                <span className="font-semibold">{s.email}</span>
                {s.label && <span className="ml-2 text-xs text-slate-500">{s.label}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-x-3 text-xs">
        {email && !isEmail(email) && !open && (
          <span className="font-semibold text-ineligible">메일 주소 형식을 확인해 주세요.</span>
        )}
      </div>
    </div>
  );
}
