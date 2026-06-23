import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "success" | "danger" | "warning" | "info";
};

export function Badge({ className, tone = "neutral", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-1 text-xs font-medium",
        tone === "neutral" && "bg-zinc-100 text-zinc-700",
        tone === "success" && "bg-emerald-50 text-emerald-700",
        tone === "danger" && "bg-red-50 text-red-700",
        tone === "warning" && "bg-amber-50 text-amber-700",
        tone === "info" && "bg-cyan-50 text-cyan-700",
        className,
      )}
      {...props}
    />
  );
}
