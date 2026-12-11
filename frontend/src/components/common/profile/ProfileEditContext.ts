import { createContext } from "react";
import type { StudentProfile } from "@/api/client";
import type { SsaDraft } from "./ssaFields";

export const ProfileEditContext = createContext<{ student: StudentProfile; save: (changes: Record<string, unknown>) => Promise<void> } | null>(null);

export const SectionDraftContext = createContext<{ draft: SsaDraft; set: <K extends keyof SsaDraft>(key: K, value: SsaDraft[K]) => void } | null>(null);
