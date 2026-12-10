import type { Contact } from "@/api/client";

const DOMAINS = ["sookmyung.ac.kr", "naver.com", "gmail.com", "kosaf.go.kr", "daum.net", "hanmail.net"];
const MAX_SUGGESTIONS = 6;

export function isEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

export interface EmailSuggestion {
  email: string;
  label: string;
}

function knownDomains(contacts: Contact[]): string[] {
  return [...new Set([...contacts.map((c) => c.email.split("@")[1]).filter(Boolean), ...DOMAINS])];
}

export function suggestEmails(value: string, contacts: Contact[]): EmailSuggestion[] {
  const q = value.trim().toLowerCase();
  const result: EmailSuggestion[] = contacts
    .filter((c) => c.email !== q && `${c.email} ${c.label}`.toLowerCase().includes(q))
    .map((c) => ({ email: c.email, label: c.label || "이전 공고에서 사용" }));
  const at = q.indexOf("@");
  const local = at === -1 ? q : q.slice(0, at);
  if (/^[a-z0-9._%+-]+$/.test(local)) {
    const typed = at === -1 ? "" : q.slice(at + 1);
    for (const domain of knownDomains(contacts)) {
      const email = `${local}@${domain}`;
      if (domain.startsWith(typed) && email !== q && !result.some((r) => r.email === email)) result.push({ email, label: "" });
    }
  }
  return result.slice(0, MAX_SUGGESTIONS);
}
