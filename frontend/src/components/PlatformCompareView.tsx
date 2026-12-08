import { useState } from "react";
import {
  ArrowRight,
  Award,
  Clock,
  ExternalLink,
  Loader2,
  Search,
  ShoppingCart,
  Tag,
  X,
} from "lucide-react";
import type { PlatformComparisonResponse, PlatformQuote } from "../types";

interface Props {
  comparison: PlatformComparisonResponse | null;
  loading: boolean;
  submittingPlatform: string | null;
  onSelectPlatform: (quote: PlatformQuote) => Promise<void>;
  onRemoveListItem: (itemName: string, unit: string) => Promise<void>;
  onGoToIdeal: () => void;
}

export function getPlatformSearchUrl(platformId: string, query: string): string {
  const q = encodeURIComponent(query.trim());
  switch (platformId) {
    case "blinkit":
      return `https://blinkit.com/s/?q=${q}`;
    case "zepto":
      return `https://www.zeptonow.com/search?query=${q}`;
    case "instamart":
      return `https://www.swiggy.com/instamart/search?custom_back=true&query=${q}`;
    case "zomato":
      return `https://www.zomato.com/search?q=${q}`;
    default:
      return `https://www.google.com/search?q=${q}`;
  }
}

export function PlatformCompareView({
  comparison,
  loading,
  submittingPlatform,
  onSelectPlatform,
  onRemoveListItem,
  onGoToIdeal,
}: Props) {
  const [quickQuery, setQuickQuery] = useState("beans");
  const isLocked = submittingPlatform !== null;
  const bestPlatform = comparison?.platforms.find((p) => p.is_best_value) ?? null;
  const maxTotal =
    comparison && comparison.platforms.length > 0
      ? Math.max(...comparison.platforms.map((p) => p.total))
      : 0;
  const bestSavings = bestPlatform ? Math.max(0, maxTotal - bestPlatform.total) : 0;

  const basketItems = comparison?.platforms[0]?.items ?? [];
  const trimmedQuery = quickQuery.trim();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">
            Compare &amp; Open in Grocery Apps
          </h2>
          <p className="mt-1 text-sm font-medium text-[#686B78]">
            Estimated basket comparison plus direct search deep-links into Blinkit, Zepto, Swiggy Instamart, and Zomato.
          </p>
        </div>

        {bestPlatform && comparison && comparison.item_count > 0 && (
          <button
            type="button"
            disabled={isLocked}
            onClick={() => void onSelectPlatform(bestPlatform)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B7A5C] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#09634A] disabled:opacity-40 transition cursor-pointer"
          >
            <Award className="h-4 w-4" />
            Select Cheapest ({bestPlatform.name} &middot; &#8377;{bestPlatform.total})
          </button>
        )}
      </div>

      {/* Direct App Search Launcher */}
      <section className="rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1C1E21]">
              Direct App Search
            </h3>
            <p className="text-xs font-medium text-[#686B78]">
              Type any item (e.g. beans, paneer, milk) to open the store directly with it in the search bar.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#8E929E]" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Search any grocery item (e.g. beans)..."
              className="w-full rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] py-2.5 pl-10 pr-4 text-sm font-semibold text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "instamart", label: "Swiggy Instamart" },
                { id: "blinkit", label: "Blinkit" },
                { id: "zepto", label: "Zepto" },
                { id: "zomato", label: "Zomato" },
              ] as const
            ).map((store) => (
              <a
                key={store.id}
                href={trimmedQuery ? getPlatformSearchUrl(store.id, trimmedQuery) : "#"}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!trimmedQuery) e.preventDefault();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition ${
                  trimmedQuery
                    ? "bg-[#111111] text-white hover:bg-[#0B7A5C]"
                    : "pointer-events-none bg-[#E4E6EB] text-[#8E929E]"
                }`}
              >
                {store.label}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Unified Shopping List Pill Strip */}
      {comparison && comparison.item_count > 0 && (
        <section className="rounded-[24px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wide text-[#1C1E21]">
              Unified Shopping List ({comparison.item_count} item
              {comparison.item_count === 1 ? "" : "s"})
            </span>
            {comparison.shopping_list_id && (
              <span className="font-mono text-[11px] text-[#8E929E]">
                List #{comparison.shopping_list_id.slice(0, 8)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {basketItems.map((item) => (
              <span
                key={`${item.name}-${item.unit ?? ""}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF7F3] px-3.5 py-1.5 text-xs font-bold capitalize text-[#0B7A5C]"
              >
                <button
                  type="button"
                  onClick={() => setQuickQuery(item.name)}
                  className="hover:underline cursor-pointer"
                  title={`Load "${item.name}" into Direct App Search`}
                >
                  {item.name}
                </button>
                {item.quantity && (
                  <span className="font-medium text-[#4A4E5A]">
                    ({item.quantity} {item.unit ?? ""})
                  </span>
                )}
                {comparison.shopping_list_id && (
                  <button
                    type="button"
                    onClick={() => void onRemoveListItem(item.name, item.unit ?? "")}
                    className="rounded-full p-0.5 hover:bg-[#0B7A5C] hover:text-white transition cursor-pointer"
                    title={`Remove ${item.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="rounded-[28px] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
          Fetching basket quotes...
        </div>
      ) : !comparison || comparison.item_count === 0 ? (
        <div className="rounded-[28px] bg-white p-12 text-center shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
          <ShoppingCart className="mx-auto h-10 w-10 text-[#C4C7CF]" />
          <p className="mt-3 text-base font-extrabold text-[#1C1E21]">
            Your unified shopping list is empty
          </p>
          <p className="mt-1 text-xs font-medium text-[#686B78]">
            Send missing recipe ingredients or add staples in Weekly Plan first.
          </p>
          <button
            type="button"
            onClick={onGoToIdeal}
            className="mt-4 rounded-xl bg-[#0B7A5C] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#09634A] cursor-pointer"
          >
            Go to Weekly Plan
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {comparison.platforms.map((quote) => {
            const isThisSubmitting = submittingPlatform === quote.platform_id;

            return (
              <div
                key={quote.platform_id}
                className={`relative flex flex-col justify-between overflow-hidden rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] transition hover:-translate-y-0.5 ${
                  quote.is_best_value ? "ring-2 ring-[#0B7A5C]" : ""
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xl font-extrabold text-[#1C1E21]">{quote.name}</h3>
                      <p className="text-xs font-medium text-[#686B78]">{quote.tagline}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F5F7] px-2.5 py-1 text-xs font-bold tabular-nums text-[#1C1E21]">
                      <Clock className="h-3 w-3 text-[#0B7A5C]" />
                      {quote.eta_minutes}m
                    </span>
                  </div>

                  {quote.is_best_value && (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF7F3] px-3 py-1 text-xs font-extrabold text-[#0B7A5C]">
                      <Award className="h-3.5 w-3.5" />
                      BEST VALUE{bestSavings > 0 ? ` · SAVE ₹${bestSavings}` : ""}
                    </div>
                  )}

                  <div className="space-y-2 rounded-2xl bg-[#F8F9FA] p-4 text-xs tabular-nums">
                    <div className="flex justify-between font-medium text-[#686B78]">
                      <span>Subtotal ({quote.total_packs} packs)</span>
                      <span>&#8377;{quote.subtotal}</span>
                    </div>
                    <div className="flex justify-between font-medium text-[#686B78]">
                      <span>Delivery Fee</span>
                      <span>&#8377;{quote.delivery_fee}</span>
                    </div>
                    <div className="flex justify-between font-medium text-[#686B78]">
                      <span>Handling Fee</span>
                      <span>&#8377;{quote.handling_fee}</span>
                    </div>
                    {quote.coupon_code && quote.coupon_discount > 0 && (
                      <div className="flex justify-between font-extrabold text-[#0B7A5C]">
                        <span className="inline-flex items-center gap-1">
                          <Tag className="h-3 w-3" />
                          {quote.coupon_code}
                        </span>
                        <span>-&#8377;{quote.coupon_discount}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[#E4E6EB] pt-2.5 text-base font-extrabold text-[#1C1E21]">
                      <span>Est. Total</span>
                      <span>&#8377;{quote.total}</span>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-[10px] font-extrabold uppercase tracking-wider text-[#8E929E]">
                      Items (click to search in {quote.name})
                    </p>
                    <ul className="space-y-1.5 text-xs">
                      {quote.items.map((item) => (
                        <li
                          key={item.name}
                          className="flex items-center justify-between gap-2 font-medium text-[#4A4E5A]"
                        >
                          <a
                            href={getPlatformSearchUrl(quote.platform_id, item.name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 capitalize text-[#1C1E21] hover:text-[#0B7A5C] hover:underline"
                          >
                            <span>{item.name}</span>
                            <ExternalLink className="h-3 w-3 text-[#8E929E]" />
                          </a>
                          <span className="font-extrabold tabular-nums text-[#1C1E21]">
                            &#8377;{item.price}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between gap-3 border-t border-[#F2F3F5] pt-4">
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => void onSelectPlatform(quote)}
                    className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold text-white transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                      quote.is_best_value
                        ? "bg-[#0B7A5C] hover:bg-[#09634A]"
                        : "bg-[#111111] hover:bg-[#2A2D32]"
                    }`}
                  >
                    {isThisSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Creating Cart...
                      </>
                    ) : (
                      `Select ${quote.name}`
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => void onSelectPlatform(quote)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0B7A5C] text-white hover:bg-[#09634A] disabled:opacity-40 transition cursor-pointer"
                    aria-label={`Select ${quote.name}`}
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
