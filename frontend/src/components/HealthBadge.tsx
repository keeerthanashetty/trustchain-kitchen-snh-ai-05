import { AlertTriangle, Leaf, Scale } from "lucide-react";
import type { HealthClassification } from "../types";

interface HealthBadgeProps {
  classification: HealthClassification | "No Data";
  score?: number | null;
  size?: "sm" | "md";
}

export function HealthBadge({
  classification,
  score,
  size = "sm",
}: HealthBadgeProps) {
  const padding = size === "sm" ? "px-2.5 py-0.5 text-[11px]" : "px-3 py-1 text-xs";

  if (classification === "Healthy") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-100/90 font-extrabold text-emerald-900 ${padding}`}
      >
        <Leaf className="h-3 w-3 text-emerald-600" />
        <span>Healthy</span>
        {typeof score === "number" && <span className="opacity-80">· {score}%</span>}
      </span>
    );
  }

  if (classification === "Moderate") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100/90 font-extrabold text-amber-900 ${padding}`}
      >
        <Scale className="h-3 w-3 text-amber-600" />
        <span>Moderate</span>
        {typeof score === "number" && <span className="opacity-80">· {score}%</span>}
      </span>
    );
  }

  if (classification === "Unhealthy") {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-100/90 font-extrabold text-rose-900 ${padding}`}
      >
        <AlertTriangle className="h-3 w-3 text-rose-600" />
        <span>Unhealthy</span>
        {typeof score === "number" && <span className="opacity-80">· {score}%</span>}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-100 font-bold text-zinc-500 ${padding}`}
    >
      No meals logged
    </span>
  );
}
