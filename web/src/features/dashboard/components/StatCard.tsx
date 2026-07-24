import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/cn";

interface StatCardProps {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "amber" | "red";
  className?: string;
  children?: ReactNode;
}

const VALUE_TONE_CLASSES: Record<NonNullable<StatCardProps["tone"]>, string> = {
  default: "text-slate-900",
  amber: "text-amber-600",
  red: "text-red-600",
};

/** Compact metric tile used across the role dashboards. */
export function StatCard({ label, value, hint, tone = "default", className, children }: StatCardProps) {
  return (
    <Card className={className}>
      <CardContent className="space-y-1 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        <p className={cn("text-2xl font-semibold", VALUE_TONE_CLASSES[tone])}>{value}</p>
        {hint && <p className="text-xs text-slate-400">{hint}</p>}
        {children}
      </CardContent>
    </Card>
  );
}

export function StatCardSkeleton() {
  return (
    <Card>
      <CardContent className="space-y-2 p-4">
        <div className="h-3 w-20 animate-pulse rounded bg-slate-100" />
        <div className="h-7 w-16 animate-pulse rounded bg-slate-100" />
      </CardContent>
    </Card>
  );
}
