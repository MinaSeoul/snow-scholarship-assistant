/**
 * 작년 이맘때 열린 공고: 예년(최근 3년) 회차 중 "오늘과 같은 시기"에 열렸던 것을 찾는다.
 *
 * - 이맘때 = 예년의 같은 날짜 기준 2주 전 ~ 30일 뒤. 곧 열릴 수 있는 공고를 미리 준비하라는 뜻이라 앞쪽을 넉넉히 본다.
 * - 회차 날짜는 /history가 고른 기준 날짜(모집 시작, 없으면 공고 게시)를 그대로 쓴다.
 * - 과거 기준일 뿐 올해 일정을 확정하는 값이 아니다. 화면 문구도 "예년에는 이 시기에 있었어요"로 쓴다.
 */
import { useEffect, useState } from "react";
import { historyApi, type HistoryResponse, type HistoryRound } from "@/api/client";

export const WINDOW_BEFORE_DAYS = 14;
export const WINDOW_AFTER_DAYS = 30;

export const BASIS_LABELS: Record<HistoryRound["basis"], string> = {
  recruit_start: "모집 시작",
  posted_at: "공고 게시",
};

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function sameDateInYear(today: string, year: number): string {
  const md = today.slice(5, 10) === "02-29" ? "02-28" : today.slice(5, 10);
  return `${year}-${md}`;
}

export interface AroundNowMatch {
  round: HistoryRound;
  /** 예년 같은 날짜와의 차이 (음수 = 오늘보다 이른 시기) */
  offsetDays: number;
  rounds: HistoryRound[];
}

/** 이맘때 열린 회차를 찾는다. 여러 해에 걸쳐 있으면 가장 최근 회차를 대표로 */
export function findAroundNow(history: HistoryResponse, today: string): AroundNowMatch | null {
  if (history.status !== "has_history") return null;
  const thisYear = Number(today.slice(0, 4));
  const matches: { round: HistoryRound; offset: number }[] = [];
  for (const round of history.rounds ?? []) {
    const year = Number(round.date.slice(0, 4));
    if (year >= thisYear) continue;
    const offset = dayNumber(round.date) - dayNumber(sameDateInYear(today, year));
    if (offset >= -WINDOW_BEFORE_DAYS && offset <= WINDOW_AFTER_DAYS) matches.push({ round, offset });
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.round.date.localeCompare(a.round.date));
  return {
    round: matches[0].round,
    offsetDays: matches[0].offset,
    rounds: matches.map((m) => m.round),
  };
}

export function roundDate(round: HistoryRound): string {
  return round.date.slice(0, 10).replaceAll("-", ".");
}

export function roundsByBasis(rounds: HistoryRound[]): { basis: HistoryRound["basis"]; label: string; dates: string[] }[] {
  return (Object.keys(BASIS_LABELS) as HistoryRound["basis"][]).flatMap((basis) => {
    const dates = rounds.filter((round) => round.basis === basis).map(roundDate);
    return dates.length > 0 ? [{ basis, label: BASIS_LABELS[basis], dates }] : [];
  });
}

/** "11/16 ~ 12/30": 올해 달력 기준 이맘때 범위 */
export function windowLabel(today: string): string {
  const base = dayNumber(today);
  const fmt = (n: number) => {
    const d = new Date(n * 86_400_000);
    return `${d.getUTCMonth() + 1}/${String(d.getUTCDate()).padStart(2, "0")}`;
  };
  return `${fmt(base - WINDOW_BEFORE_DAYS)} ~ ${fmt(base + WINDOW_AFTER_DAYS)}`;
}

const cache = new Map<string, Promise<HistoryResponse | null>>();

function load(id: string) {
  let p = cache.get(id);
  if (!p) {
    p = historyApi.get(id).catch(() => null);
    cache.set(id, p);
  }
  return p;
}

export function useHistories(ids: string[]): Map<string, HistoryResponse> | null {
  const key = ids.join(",");
  const [data, setData] = useState<Map<string, HistoryResponse> | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    void Promise.all(ids.map(load)).then((results) => {
      if (!alive) return;
      const map = new Map<string, HistoryResponse>();
      results.forEach((r, i) => r && map.set(ids[i], r));
      setData(map);
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return data;
}
