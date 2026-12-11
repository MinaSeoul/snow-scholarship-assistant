import { Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { scholarshipApi, type RecommendedScholarship } from "@/api/client";
import { cn } from "@/lib/utils";

type Props = { studentId: string };

/** 맞춤 목록 맨 위의 「나에게 잘 맞는 공고」. 판정 결과로 고른 최대 3건이고, 코드로 계산해서 AI를 부르지 않는다.
 *  "지원 가능"이라는 뜻이 아니라 자동으로 확인된 조건이 맞고 직접 확인할 것이 적다는 뜻이다.
 *  불러오지 못하거나 추천할 공고가 없으면 아무것도 그리지 않는다 (아래 맞춤 목록이 그대로 있다). */
export function RecommendedScholarships({ studentId }: Props) {
  const [items, setItems] = useState<RecommendedScholarship[]>([]);

  useEffect(() => {
    let alive = true;
    scholarshipApi
      .recommended(studentId)
      .then((res) => alive && setItems(res.items))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [studentId]);

  return <RecommendedList items={items} />;
}

/** 화면만 그리는 부분 (추천할 공고가 없으면 아무것도 그리지 않는다) */
export function RecommendedList({ items }: { items: RecommendedScholarship[] }) {
  if (items.length === 0) return null;

  return (
    <section aria-label="나에게 잘 맞는 공고" className="mb-6 rounded-2xl border border-brand-line bg-brand-soft/30 p-4 sm:p-5">
      <div className="mb-3 flex flex-col gap-1">
        <h2 className="flex items-center gap-1.5 text-base font-extrabold text-slate-900">
          <Sparkles className="h-4 w-4 text-brand" />
          나에게 잘 맞는 공고
        </h2>
        <p className="text-wrap-ko text-xs leading-5 text-slate-600">
          내 정보로 자동 확인한 조건이 맞고, 직접 확인할 것이 적은 공고예요. 지원 가능하다는 뜻은 아니니 공고 원문을 꼭 확인하세요.
        </p>
      </div>
      <ol className="grid gap-3 lg:grid-cols-3">
        {items.map((item, i) => (
          <li key={item.scholarship_id} className="group relative flex flex-col rounded-xl border border-purple-200 bg-white p-3.5 transition-colors hover:border-purple-400">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="grid h-5 w-5 place-items-center rounded-full bg-brand text-xs font-bold text-white">{i + 1}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-bold",
                  item.personal_match ? "bg-eligible-soft text-eligible" : "bg-slate-100 text-slate-600",
                )}
              >
                {item.personal_match ? "내 조건이 맞아요" : "자동 확인을 통과했어요"}
              </span>
              {item.dday && <span className="text-xs font-bold text-slate-500">{item.dday}</span>}
            </div>
            <Link
              to={`/scholarships/${encodeURIComponent(item.scholarship_id)}`}
              // 카드 어디를 눌러도 상세로 간다 (제목 링크를 카드 전체로 넓힘, 키보드는 제목 링크 그대로)
              className="text-wrap-ko text-sm font-bold leading-5 text-slate-900 after:absolute after:inset-0 after:rounded-xl after:content-[''] group-hover:text-brand group-hover:underline"
            >
              {item.name}
            </Link>
            {item.amount && <p className="mt-0.5 text-xs text-slate-500">{item.amount}</p>}
            <ul className="mt-2 flex flex-col gap-1">
              {(item.matched ?? []).map((m) => (
                <li key={m} className="text-wrap-ko text-xs leading-5 text-slate-700">✓ {m}</li>
              ))}
            </ul>
            {(item.to_check ?? []).length > 0 && (
              <div className="mt-2 border-t border-line pt-2">
                <p className="text-xs font-bold text-check">직접 확인할 것</p>
                <ul className="mt-0.5 flex flex-col gap-0.5">
                  {(item.to_check ?? []).map((c) => (
                    <li key={c} className="text-wrap-ko text-xs leading-5 text-slate-600">· {c}</li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
