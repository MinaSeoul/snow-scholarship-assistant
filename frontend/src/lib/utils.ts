import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge<"wrap-ko">({ extend: { classGroups: { "wrap-ko": ["text-wrap-ko"] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
