import { useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Plus,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import {
  buildBlinkitUrl,
  buildZeptoUrl,
  getFoodEmoji,
  normalizeItemName,
} from "../foodIcons";
import type { GroceryItem } from "../types";

interface Box3WeeklyRestockProps {
  staples: GroceryItem[];
  activeFridgeNames: string[];
  onAddStaple: (name: string) => Promise<void>;
  onRemoveStaple: (name: string, unit?: string | null) => Promise<void>;
  onNotify: (kind: "success" | "error", text: string) => void;
}

const QUICK_STAPLES = [
  "Milk",
  "Eggs",
  "Bread",
  "Spinach",
  "Tomatoes",
  "Avocado",
  "Bananas",
  "Greek Yogurt",
];

export function Box3WeeklyRestock({
  staples,
  activeFridgeNames,
  onAddStaple,
  onRemoveStaple,
  onNotify,
}: Box3WeeklyRestockProps) {
  const [newStaple, setNewStaple] = useState("");
  const [adding, setAdding] = useState(false);
  const [batchPlatform, setBatchPlatform] = useState<"zepto" | "blinkit">("zepto");

  const fridgeSet = useMemo(
    () => new Set(activeFridgeNames.map((n) => normalizeItemName(n))),
    [activeFridgeNames]
  );

  const { missingStaples, stockedStaples } = useMemo(() => {
    const missing: GroceryItem[] = [];
    const stocked: GroceryItem[] = [];
    for (const item of staples) {
      if (fridgeSet.has(normalizeItemName(item.name))) {
        stocked.push(item);
      } else {
        missing.push(item);
      }
    }
    return { missingStaples: missing, stockedStaples: stocked };
  }, [staples, fridgeSet]);

  const existingStapleKeys = useMemo(
    () => new Set(staples.map((s) => normalizeItemName(s.name))),
    [staples]
  );

  const availablePresets = QUICK_STAPLES.filter(
    (preset) => !existingStapleKeys.has(normalizeItemName(preset))
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStaple.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    try {
      await onAddStaple(trimmed);
      setNewStaple("");
    } finally {
      setAdding(false);
    }
  };

  const handleOrderAllMissing = async () => {
    if (missingStaples.length === 0) return;
    const urls = missingStaples.map((item) =>
      batchPlatform === "zepto"
        ? buildZeptoUrl(item.name)
        : buildBlinkitUrl(item.name)
    );

    let opened = 0;
    for (const url of urls) {
      const win = window.open(url, "_blank", "noopener,noreferrer");
      if (win) opened += 1;
    }

    const summaryList = missingStaples.map((m) => m.name).join(", ");
    try {
      await navigator.clipboard.writeText(summaryList);
    } catch {
      // ignore clipboard denial
    }

    if (opened === urls.length) {
      onNotify(
        "success",
        `Opened ${opened} ${batchPlatform === "zepto" ? "Zepto" : "Blinkit"} search tabs for your missing staples.`
      );
    } else {
      onNotify(
        "success",
        `Opened ${opened}/${urls.length} tabs (popups may be limited by browser). Copied missing list: ${summaryList}`
      );
    }
  };

  return (
    <section className="flex flex-col rounded-3xl border-2 border-teal-200/90 bg-white/95 p-5 shadow-lg shadow-teal-900/5 transition-all duration-300 hover:shadow-xl hover:shadow-teal-900/10">
      {/* Box Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-cyan-600 text-lg font-extrabold text-white shadow-md shadow-teal-500/25">
            3
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900">
              Weekly Staples &amp; Restock
            </h2>
            <p className="text-xs font-medium text-teal-700">
              Cross-checked with Box 1 · 1-click Zepto &amp; Blinkit
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold ${
            missingStaples.length === 0
              ? "bg-emerald-100 text-emerald-800"
              : "bg-rose-100 text-rose-800"
          }`}
        >
          {missingStaples.length === 0
            ? "All stocked!"
            : `${missingStaples.length} missing`}
        </span>
      </div>

      {/* Customizable Weekly Staples List */}
      <div className="mb-4 rounded-2xl border border-teal-100 bg-teal-50/50 p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-teal-900">
            My Weekly Staples ({staples.length})
          </span>
          <span className="text-[11px] font-semibold text-teal-700">
            {stockedStaples.length} in fridge
          </span>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5">
          {staples.map((item) => {
            const inFridge = fridgeSet.has(normalizeItemName(item.name));
            return (
              <span
                key={`${item.name}-${item.unit ?? ""}`}
                className={`animate-pop-in inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition-all ${
                  inFridge
                    ? "border-emerald-300 bg-emerald-100/80 text-emerald-900"
                    : "border-orange-300 bg-orange-50 text-orange-900"
                }`}
              >
                <span>{getFoodEmoji(item.name)}</span>
                <span className="capitalize">{item.name}</span>
                {inFridge && <Check className="h-3 w-3 text-emerald-700" />}
                <button
                  type="button"
                  onClick={() => void onRemoveStaple(item.name, item.unit)}
                  aria-label={`Remove ${item.name} from weekly staples`}
                  className="ml-0.5 rounded-full p-0.5 text-zinc-400 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>

        {/* Add Staple Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
          <input
            type="text"
            value={newStaple}
            onChange={(e) => setNewStaple(e.target.value)}
            placeholder="Add weekly staple (e.g. Milk, Eggs)..."
            className="flex-1 rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 placeholder:text-zinc-400 outline-none focus:border-teal-500"
          />
          <button
            type="submit"
            disabled={adding}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>

        {/* Quick Preset Chips */}
        {availablePresets.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-teal-700">
              Quick add:
            </span>
            {availablePresets.slice(0, 5).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => void onAddStaple(preset)}
                className="rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 transition-colors cursor-pointer"
              >
                + {preset}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Missing Items + Quick-Commerce Deep Links */}
      <div className="flex flex-1 flex-col">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
            Missing from Fridge
          </h3>
          {missingStaples.length > 0 && (
            <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setBatchPlatform("zepto")}
                className={`rounded-lg px-2.5 py-1 transition-all cursor-pointer ${
                  batchPlatform === "zepto"
                    ? "bg-purple-600 text-white shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                Zepto
              </button>
              <button
                type="button"
                onClick={() => setBatchPlatform("blinkit")}
                className={`rounded-lg px-2.5 py-1 transition-all cursor-pointer ${
                  batchPlatform === "blinkit"
                    ? "bg-amber-400 text-zinc-950 shadow-sm"
                    : "text-zinc-600 hover:text-zinc-900"
                }`}
              >
                Blinkit
              </button>
            </div>
          )}
        </div>

        {missingStaples.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/60 p-6 text-center">
            <span className="text-3xl animate-float-slow">🎉</span>
            <p className="text-sm font-extrabold text-emerald-900">
              All weekly staples are in your fridge!
            </p>
            <p className="text-xs text-emerald-700">
              Add more staples above or toggle items in Box 1 to restock.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-3 flex flex-col gap-2 overflow-y-auto">
              {missingStaples.map((item) => (
                <div
                  key={`missing-${item.name}`}
                  className="animate-pop-in flex items-center justify-between gap-2 rounded-2xl border border-orange-200/80 bg-gradient-to-r from-orange-50/70 to-amber-50/50 px-3 py-2.5 transition-all hover:border-orange-300"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-lg">{getFoodEmoji(item.name)}</span>
                    <span className="truncate text-xs font-extrabold capitalize text-zinc-900">
                      {item.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={buildZeptoUrl(item.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl bg-purple-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-sm transition-transform hover:scale-105 hover:bg-purple-700"
                    >
                      Zepto
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    <a
                      href={buildBlinkitUrl(item.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-2.5 py-1.5 text-[11px] font-extrabold text-zinc-950 shadow-sm transition-transform hover:scale-105 hover:bg-amber-300"
                    >
                      Blinkit
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>

            {/* Order All Missing Helper */}
            <button
              type="button"
              onClick={() => void handleOrderAllMissing()}
              className={`mt-auto flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold shadow-md transition-all hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer ${
                batchPlatform === "zepto"
                  ? "bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white shadow-purple-500/25"
                  : "bg-gradient-to-r from-amber-400 to-yellow-400 text-zinc-950 shadow-amber-500/25"
              }`}
            >
              <ShoppingBag className="h-4 w-4" />
              <span>
                Order All Missing ({missingStaples.length}) on{" "}
                {batchPlatform === "zepto" ? "Zepto" : "Blinkit"}
              </span>
              <Sparkles className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </section>
  );
}
