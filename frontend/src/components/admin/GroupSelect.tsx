import { useEffect, useState } from "react";
import { adminApi, type AdminGroup } from "@/api/client";
import { Field, INPUT } from "./FormParts";

export function GroupSelect({ value, onChange, emptyLabel }: { value: string; onChange: (value: string) => void; emptyLabel?: string }) {
  const [groups, setGroups] = useState<AdminGroup[]>([]);
  useEffect(() => {
    adminApi.groups().then((res) => setGroups(res.items)).catch(() => setGroups([]));
  }, []);
  const known = groups.some((g) => g.group_id === value);
  return (
    <Field label="같은 장학 묶음" hint="지난 공고와 묶으면 학생에게 이맘때 공고가 보여요">
      <select className={INPUT} value={value} onChange={(e) => onChange(e.target.value)}>
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {value && !known && <option value={value}>{value}</option>}
        {groups.map((g) => (
          <option key={g.group_id} value={g.group_id}>{g.name}{g.rounds > 0 ? ` · 지난 공고 ${g.rounds}개` : ""}</option>
        ))}
      </select>
    </Field>
  );
}
