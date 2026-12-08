import { useMemo, useState } from "react";
import {
  Activity,
  Calendar,
  Leaf,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { getFoodEmoji } from "../foodIcons";
import type { DailyHealthPoint, HealthTrackerResponse } from "../types";
import { HealthBadge } from "./HealthBadge";

export type DateRangePreset = "7d" | "30d" | "90d" | "custom";

interface HealthGraphSectionProps {
  tracker: HealthTrackerResponse | null;
  loading: boolean;
  preset: DateRangePreset;
  startDate: string;
  endDate: string;
  activeFridgeNames: string[];
  onSelectPreset: (preset: DateRangePreset) => void;
  onCustomDateChange: (start: string, end: string) => void;
  onLogCustomMeal: (payload: {
    meal_name: string;
    ingredients: string[];
    date: string;
    source: "custom" | "fridge";
  }) => Promise<void>;
  onDeleteLog: (logId: string) => Promise<void>;
}

const QUICK_MEAL_IDEAS = [
  { label: "🥗 Grilled Chicken Salad", name: "Grilled Chicken & Spinach Salad", ingredients: ["chicken breast", "spinach", "tomatoes", "olive oil"] },
  { label: "🍳 Spinach Omelette", name: "Spinach & Egg Omelette", ingredients: ["eggs", "spinach", "olive oil"] },
  { label: "🍔 Burger & Fries", name: "Cheese Burger & French Fries", ingredients: ["burger", "fries", "cheese"] },
  { label: "🍩 Donut & Milkshake", name: "Chocolate Donut & Milkshake", ingredients: ["donut", "chocolate", "milkshake"] },
];

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatFullDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function HealthGraphSection({
  tracker,
  loading,
  preset,
  startDate,
  endDate,
  activeFridgeNames,
  onSelectPreset,
  onCustomDateChange,
  onLogCustomMeal,
  onDeleteLog,
}: HealthGraphSectionProps) {
  const [mealInput, setMealInput] = useState("");
  const [mealDate, setMealDate] = useState(getTodayIso);
  const [submitting, setSubmitting] = useState(false);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  const daily = tracker?.daily ?? [];
  const summary = tracker?.summary;

  // Determine which day to inspect: hovered takes priority, else pinned, else latest logged day
  const activeIdx = useMemo(() => {
    if (hoveredIdx !== null && daily[hoveredIdx]) return hoveredIdx;
    if (pinnedIdx !== null && daily[pinnedIdx]) return pinnedIdx;
    for (let i = daily.length - 1; i >= 0; i -= 1) {
      if (daily[i].meal_count > 0) return i;
    }
    return daily.length > 0 ? daily.length - 1 : null;
  }, [daily, hoveredIdx, pinnedIdx]);

  const activeDay: DailyHealthPoint | null =
    activeIdx !== null ? daily[activeIdx] ?? null : null;

  const hoveredDay: DailyHealthPoint | null =
    hoveredIdx !== null ? daily[hoveredIdx] ?? null : null;

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mealInput.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onLogCustomMeal({
        meal_name: trimmed,
        ingredients: trimmed
          .split(/[,&+]/)
          .map((s) => s.trim())
          .filter(Boolean),
        date: mealDate || getTodayIso(),
        source: "custom",
      });
      setMealInput("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickIdea = async (idea: (typeof QUICK_MEAL_IDEAS)[number]) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onLogCustomMeal({
        meal_name: idea.name,
        ingredients: idea.ingredients,
        date: mealDate || getTodayIso(),
        source: "custom",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogFridgePlate = async () => {
    if (activeFridgeNames.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const sample = activeFridgeNames.slice(0, 4);
      await onLogCustomMeal({
        meal_name: `Fridge Plate (${sample.join(", ")})`,
        ingredients: sample,
        date: mealDate || getTodayIso(),
        source: "fridge",
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Build SVG smooth trend points for logged days
  const chartHeight = 200;
  const chartWidth = Math.max(600, daily.length * 22);
  const padX = 16;
  const padTop = 18;
  const padBottom = 10;
  const usableHeight = chartHeight - padTop - padBottom;

  const barStep = daily.length > 0 ? (chartWidth - padX * 2) / daily.length : 20;
  const barWidth = Math.max(5, Math.min(26, barStep * 0.64));

  const trendPoints = useMemo(() => {
    const pts: Array<{ x: number; y: number; score: number }> = [];
    daily.forEach((d, idx) => {
      if (d.score === null) return;
      const x = padX + idx * barStep + barStep / 2;
      const y = padTop + usableHeight * (1 - d.score / 100);
      pts.push({ x, y, score: d.score });
    });
    return pts;
  }, [daily, barStep, usableHeight]);

  const trendPath = useMemo(() => {
    if (trendPoints.length < 2) return "";
    return trendPoints
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");
  }, [trendPoints]);

  const rangeLabel =
    preset === "7d"
      ? "this week"
      : preset === "30d"
      ? "in the last 30 days"
      : preset === "90d"
      ? "in the last 90 days"
      : "in this date range";

  return (
    <section
      id="health-graph"
      className="mt-8 rounded-3xl border-2 border-emerald-200/90 bg-white/95 p-5 sm:p-6 shadow-xl shadow-emerald-950/5"
    >
      {/* Top Header + Date Range Controls */}
      <div className="flex flex-col gap-4 border-b border-emerald-100 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-lime-500 text-white shadow-md shadow-emerald-500/25">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold tracking-tight text-zinc-900">
                My Health Graph
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                <TrendingUp className="h-3 w-3" />
                Live Meal Tracker
              </span>
            </div>
            <p className="text-xs font-medium text-zinc-500">
              Track daily eating health scores (0–100%), spot patterns, and log custom or fridge meals
            </p>
          </div>
        </div>

        {/* Flexible Date Range Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-2xl border border-emerald-200 bg-emerald-50/60 p-1 text-xs font-extrabold">
            {(
              [
                { id: "7d", label: "1W · 7D" },
                { id: "30d", label: "1M · 30D" },
                { id: "90d", label: "3M · 90D" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectPreset(opt.id)}
                className={`rounded-xl px-3 py-1.5 transition-all cursor-pointer ${
                  preset === opt.id
                    ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm"
                    : "text-zinc-600 hover:text-emerald-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-50/80 px-2.5 py-1.5 text-xs">
            <Calendar className="h-3.5 w-3.5 text-emerald-600" />
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => onCustomDateChange(e.target.value, endDate)}
              className="bg-transparent text-xs font-bold text-zinc-700 outline-none"
            />
            <span className="text-zinc-400 font-bold">→</span>
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => onCustomDateChange(startDate, e.target.value)}
              className="bg-transparent text-xs font-bold text-zinc-700 outline-none"
            />
          </div>
        </div>
      </div>

      {/* Summary Banner & Breakdown Cards */}
      {summary && (
        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-6 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-lime-50/70 to-amber-50/60 px-4 py-3.5">
            <span className="text-2xl animate-float-slow">
              {summary.average_score >= 75
                ? "🌿"
                : summary.average_score >= 50
                ? "⚖️"
                : "🍔"}
            </span>
            <div>
              <p className="text-sm font-extrabold text-zinc-900">
                {summary.total_logged_days > 0 ? (
                  <>
                    You ate healthy on{" "}
                    <span className="text-emerald-700">
                      {summary.healthy_days} out of {summary.total_logged_days}
                    </span>{" "}
                    logged days {rangeLabel}!
                  </>
                ) : (
                  "No meals logged in this date range yet."
                )}
              </p>
              <p className="text-xs font-medium text-zinc-600">
                {summary.total_meals} meals logged · Average health score:{" "}
                <strong className="text-zinc-900">{summary.average_score}%</strong>
              </p>
            </div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-center">
              <div className="text-[11px] font-bold uppercase text-emerald-700">
                Avg Score
              </div>
              <div className="mt-0.5 text-xl font-extrabold tabular-nums text-emerald-900">
                {summary.average_score}%
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-white px-3 py-2.5 text-center">
              <div className="text-[11px] font-bold uppercase text-emerald-600">
                Healthy Days
              </div>
              <div className="mt-0.5 text-xl font-extrabold tabular-nums text-emerald-700">
                {summary.healthy_days}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-white px-3 py-2.5 text-center">
              <div className="text-[11px] font-bold uppercase text-amber-600">
                Moderate
              </div>
              <div className="mt-0.5 text-xl font-extrabold tabular-nums text-amber-700">
                {summary.moderate_days}
              </div>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-white px-3 py-2.5 text-center">
              <div className="text-[11px] font-bold uppercase text-rose-600">
                Unhealthy
              </div>
              <div className="mt-0.5 text-xl font-extrabold tabular-nums text-rose-700">
                {summary.unhealthy_days}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Meal Logger */}
      <div className="mt-5 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 via-white to-emerald-50/60 p-4">
        <form
          onSubmit={(e) => void handleLogSubmit(e)}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-2 flex-1">
            <span className="text-lg">🍽️</span>
            <input
              type="text"
              value={mealInput}
              onChange={(e) => setMealInput(e.target.value)}
              placeholder="Log any meal you ate (e.g. Grilled Chicken Salad, Cheese Pizza)..."
              className="w-full rounded-xl border border-amber-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 placeholder:text-zinc-400 outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Meal log date"
              value={mealDate}
              onChange={(e) => setMealDate(e.target.value)}
              className="rounded-xl border border-amber-200 bg-white px-2.5 py-2 text-xs font-bold text-zinc-700 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:from-orange-600 hover:to-amber-600 active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {submitting ? "Logging..." : "Log Meal"}
            </button>
          </div>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">
            Quick log:
          </span>
          {activeFridgeNames.length > 0 && (
            <button
              type="button"
              onClick={() => void handleLogFridgePlate()}
              disabled={submitting}
              className="rounded-full border border-emerald-300 bg-emerald-100/80 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-200/80 transition-colors cursor-pointer"
            >
              🥬 Fridge Items Plate
            </button>
          )}
          {QUICK_MEAL_IDEAS.map((idea) => (
            <button
              key={idea.name}
              type="button"
              onClick={() => void handleQuickIdea(idea)}
              disabled={submitting}
              className="rounded-full border border-amber-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:border-orange-300 hover:bg-amber-50 transition-colors cursor-pointer"
            >
              {idea.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Chart Container */}
      <div className="mt-5 relative rounded-2xl border border-zinc-200/80 bg-gradient-to-b from-slate-50/70 to-white p-4">
        {/* Legend */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-zinc-600">
          <span>Hover or tap any bar to inspect that day&apos;s meals</span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              Healthy (75–100%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              Moderate (50–74%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              Unhealthy (&lt;50%)
            </span>
          </div>
        </div>

        {loading && daily.length === 0 ? (
          <div className="flex h-52 items-center justify-center text-sm font-bold text-zinc-500">
            Loading health graph...
          </div>
        ) : daily.length === 0 ? (
          <div className="flex h-52 items-center justify-center text-sm font-bold text-zinc-500">
            No days in selected range.
          </div>
        ) : (
          <div className="relative overflow-x-auto pb-2">
            {/* Floating Hover Tooltip */}
            {hoveredDay && hoveredIdx !== null && (
              <div
                className="pointer-events-none absolute top-2 z-20 w-64 rounded-2xl border border-zinc-200 bg-white/95 p-3 shadow-xl backdrop-blur-sm transition-all"
                style={{
                  left:
                    hoveredIdx > daily.length / 2
                      ? "16px"
                      : "calc(100% - 272px)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-zinc-900">
                    {formatFullDate(hoveredDay.date)}
                  </span>
                  <HealthBadge
                    classification={hoveredDay.classification}
                    score={hoveredDay.score}
                  />
                </div>
                {hoveredDay.meals.length === 0 ? (
                  <p className="mt-1.5 text-[11px] text-zinc-500">
                    No meals logged on this day.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {hoveredDay.meals.slice(0, 4).map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate font-semibold text-zinc-700">
                          {getFoodEmoji(m.meal_name)} {m.meal_name}
                        </span>
                        <span
                          className={`shrink-0 font-extrabold ${
                            m.classification === "Healthy"
                              ? "text-emerald-600"
                              : m.classification === "Moderate"
                              ? "text-amber-600"
                              : "text-rose-600"
                          }`}
                        >
                          {m.score}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight + 26}`}
              className="h-60 w-full min-w-[540px] select-none"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <linearGradient id="gradHealthy" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" />
                  <stop offset="100%" stopColor="#059669" />
                </linearGradient>
                <linearGradient id="gradModerate" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
                <linearGradient id="gradUnhealthy" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fb7185" />
                  <stop offset="100%" stopColor="#e11d48" />
                </linearGradient>
              </defs>

              {/* Horizontal Guidelines */}
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = padTop + usableHeight * (1 - pct / 100);
                return (
                  <g key={pct}>
                    <line
                      x1={padX}
                      x2={chartWidth - padX}
                      y1={y}
                      y2={y}
                      stroke={pct === 75 ? "#a7f3d0" : "#e4e4e7"}
                      strokeDasharray={pct === 0 ? undefined : "4 4"}
                      strokeWidth={1}
                    />
                    <text
                      x={padX}
                      y={y - 3}
                      fontSize="9"
                      fontWeight="700"
                      fill="#a1a1aa"
                    >
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {/* Color-Coded Daily Bars */}
              {daily.map((day, idx) => {
                const xCenter = padX + idx * barStep + barStep / 2;
                const x = xCenter - barWidth / 2;
                const isSelected = activeIdx === idx;
                const hasScore = day.score !== null;
                const barH = hasScore
                  ? Math.max(8, (usableHeight * (day.score ?? 0)) / 100)
                  : 6;
                const y = padTop + usableHeight - barH;

                const fill =
                  day.classification === "Healthy"
                    ? "url(#gradHealthy)"
                    : day.classification === "Moderate"
                    ? "url(#gradModerate)"
                    : day.classification === "Unhealthy"
                    ? "url(#gradUnhealthy)"
                    : "#e4e4e7";

                // Show sparse x-axis date ticks cleanly
                const stepTick = Math.max(1, Math.ceil(daily.length / 8));
                const showLabel =
                  idx === 0 || idx === daily.length - 1 || idx % stepTick === 0;

                return (
                  <g
                    key={day.date}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() => setPinnedIdx(idx)}
                  >
                    {/* Invisible wider hit column */}
                    <rect
                      x={padX + idx * barStep}
                      y={padTop}
                      width={barStep}
                      height={usableHeight + 20}
                      fill={isSelected ? "rgba(16,185,129,0.08)" : "transparent"}
                      rx={4}
                    />
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barH}
                      rx={Math.min(6, barWidth / 2)}
                      fill={fill}
                      opacity={isSelected ? 1 : 0.85}
                      stroke={isSelected ? "#18181b" : "none"}
                      strokeWidth={isSelected ? 1.5 : 0}
                    />
                    {showLabel && (
                      <text
                        x={xCenter}
                        y={chartHeight + 16}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill={isSelected ? "#047857" : "#71717a"}
                      >
                        {formatShortDate(day.date)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Smooth Trend Line Across Logged Days */}
              {trendPath && (
                <path
                  d={trendPath}
                  fill="none"
                  stroke="#0f766e"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.75}
                  pointerEvents="none"
                />
              )}
              {trendPoints.map((pt, i) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r={3}
                  fill="#ffffff"
                  stroke="#0f766e"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              ))}
            </svg>
          </div>
        )}
      </div>

      {/* Selected Day Meal Breakdown Panel */}
      {activeDay && (
        <div className="mt-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Leaf className="h-4 w-4 text-emerald-600" />
              <span className="text-sm font-extrabold text-zinc-900">
                {formatFullDate(activeDay.date)}
              </span>
              <HealthBadge
                classification={activeDay.classification}
                score={activeDay.score}
                size="md"
              />
            </div>
            <span className="text-xs font-semibold text-zinc-500">
              {activeDay.meal_count}{" "}
              {activeDay.meal_count === 1 ? "meal" : "meals"} logged
            </span>
          </div>

          {activeDay.meals.length === 0 ? (
            <p className="mt-2 text-xs text-zinc-500">
              No meals logged on {formatShortDate(activeDay.date)}. Use the form above or click{" "}
              <strong>I Ate This</strong> on a recipe in Box 2!
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {activeDay.meals.map((meal) => (
                <div
                  key={meal.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-white p-3 shadow-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base">{getFoodEmoji(meal.meal_name)}</span>
                      <span className="truncate text-xs font-extrabold text-zinc-900">
                        {meal.meal_name}
                      </span>
                      <HealthBadge
                        classification={meal.classification}
                        score={meal.score}
                      />
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-zinc-600">
                      {meal.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteLog(meal.id)}
                    aria-label={`Delete ${meal.meal_name}`}
                    title="Remove logged meal"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
