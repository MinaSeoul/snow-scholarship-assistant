import { useEffect, useState } from "react";
import { Field, INPUT } from "@/components/admin/FormParts";
import { cn } from "@/lib/utils";

export interface DocumentEntry {
  name: string;
  required: boolean;
}

const OPEN = "([{（";
const CLOSE = ")]}）";
const SEPARATORS = ",，\n";

export function splitDocuments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  [...text].forEach((char, i) => {
    if (OPEN.includes(char)) depth += 1;
    if (CLOSE.includes(char)) depth = Math.max(0, depth - 1);
    const inNumber = /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "");
    if (SEPARATORS.includes(char) && depth === 0 && !inNumber) {
      parts.push(current);
      current = "";
      return;
    }
    current += char;
  });
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

type Texts = { required: string; optional: string };

const textsOf = (items: DocumentEntry[]): Texts => ({
  required: items.filter((d) => d.required).map((d) => d.name).join(", "),
  optional: items.filter((d) => !d.required).map((d) => d.name).join(", "),
});

const entriesOf = (texts: Texts): DocumentEntry[] => [
  ...splitDocuments(texts.required).map((name) => ({ name, required: true })),
  ...splitDocuments(texts.optional).map((name) => ({ name, required: false })),
];

const same = (a: DocumentEntry[], b: DocumentEntry[]) => JSON.stringify(a) === JSON.stringify(b);

export function DocumentsInput({ items, onChange, check }: { items: DocumentEntry[]; onChange: (items: DocumentEntry[]) => void; check?: string | false }) {
  const [texts, setTexts] = useState(() => textsOf(items));

  useEffect(() => {
    if (!same(entriesOf(texts), items)) setTexts(textsOf(items));
  }, [items]);

  function update(key: keyof Texts, value: string) {
    const next = { ...texts, [key]: value };
    setTexts(next);
    onChange(entriesOf(next));
  }

  return (
    <div className="grid gap-4">
      <Field label="필수 서류" check={check} hint="쉼표로 구분해 적어 주세요">
        <textarea className={cn(INPUT, "h-auto min-h-20 py-2 leading-6")} value={texts.required} onChange={(e) => update("required", e.target.value)} placeholder="재학증명서, 성적증명서" />
      </Field>
      <Field label="선택 서류" hint="쉼표로 구분해 적어 주세요">
        <textarea className={cn(INPUT, "h-auto min-h-20 py-2 leading-6")} value={texts.optional} onChange={(e) => update("optional", e.target.value)} placeholder="추천서, 어학 성적증명서" />
      </Field>
    </div>
  );
}
