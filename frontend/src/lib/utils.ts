import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge<"wrap-ko">({ extend: { classGroups: { "wrap-ko": ["text-wrap-ko"] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function weightPercent(weight: number): number {
  return Math.round((weight > 1 ? weight : weight * 100) * 10) / 10;
}
