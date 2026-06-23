"use client";

import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export function Checkbox({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="checkbox"
      className={cn("h-4 w-4 rounded border-zinc-300 text-zinc-950 focus:ring-zinc-400", className)}
      {...props}
    />
  );
}
