import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EmptyStateProps { title: string; description: string; actionLabel?: string; onAction?: () => void }

export function EmptyState({ title, description, actionLabel, onAction }: EmptyStateProps) {
  return <div className="surface flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center"><div className="mb-4 rounded-full bg-slate-100 p-3"><Inbox className="h-6 w-6 text-slate-500" /></div><h2 className="font-bold">{title}</h2><p className="mt-2 max-w-md text-sm leading-6 text-slate-500">{description}</p>{actionLabel && onAction && <Button className="mt-5" onClick={onAction}>{actionLabel}</Button>}</div>;
}
