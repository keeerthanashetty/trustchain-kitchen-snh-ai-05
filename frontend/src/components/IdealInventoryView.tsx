import { useState, type FormEvent } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import type { GroceryItem, IdealComparisonResponse } from "../types";
import { DecisionBadge } from "./DecisionBadge";

interface Props {
  idealItems: GroceryItem[];
  comparison: IdealComparisonResponse | null;
  onAddItem: (item: GroceryItem) => Promise<void>;
  onRemoveItem: (name: string, unit: string) => Promise<void>;
  onGenerateShoppingList: () => Promise<void>;
  isGenerating: boolean;
}

const PRESET_STAPLES: GroceryItem[] = [
  { name: "milk", quantity: "1", unit: "L" },
  { name: "eggs", quantity: "12", unit: "pcs" },
  { name: "plain Greek yogurt", quantity: "400", unit: "g" },
  { name: "spinach", quantity: "200", unit: "g" },
  { name: "sour cream", quantity: "2", unit: "tbsp", healthy_swap: "plain Greek yogurt" },
];

export function IdealInventoryView({
  idealItems,
  comparison,
  onAddItem,
  onRemoveItem,
  onGenerateShoppingList,
  isGenerating,
}: Props) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [healthySwap, setHealthySwap] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || isAdding) return;
    setIsAdding(true);
    try {
      await onAddItem({
        name: trimmed,
        quantity: quantity.trim() || null,
        unit: unit.trim() || null,
        healthy_swap: healthySwap.trim() || null,
      });
      setName("");
      setQuantity("");
      setUnit("");
      setHealthySwap("");
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">
            Ideal Weekly Pantry
          </h2>
          <p className="mt-1 text-sm font-medium text-[#686B78]">
            Set your recurring household staples and generate a unified grocery list.
          </p>
        </div>

        <button
          type="button"
          disabled={isGenerating || idealItems.length === 0}
          onClick={() => void onGenerateShoppingList()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0B7A5C] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#09634A] disabled:opacity-40 transition cursor-pointer"
        >
          {isGenerating ? "Generating..." : "Generate Shopping List"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Add Staple */}
      <section className="rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] space-y-4">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="grid grid-cols-1 gap-3 sm:grid-cols-12"
        >
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Item name (e.g. beans, sour cream, eggs)"
            className="sm:col-span-4 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] px-3.5 py-2.5 text-sm font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
          />
          <input
            type="text"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="Qty"
            className="sm:col-span-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] px-3.5 py-2.5 text-sm font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
          />
          <input
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="Unit (g, L, tbsp)"
            className="sm:col-span-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] px-3.5 py-2.5 text-sm font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
          />
          <input
            type="text"
            value={healthySwap}
            onChange={(e) => setHealthySwap(e.target.value)}
            placeholder="Healthy swap"
            className="sm:col-span-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] px-3.5 py-2.5 text-sm font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={isAdding || !name.trim()}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#111111] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#2A2D32] disabled:opacity-40 transition cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-[#686B78]">Quick add:</span>
          {PRESET_STAPLES.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => void onAddItem(preset)}
              className="rounded-full bg-[#EBF7F3] px-3 py-1 font-bold capitalize text-[#0B7A5C] hover:bg-[#D5EFE6] transition cursor-pointer"
            >
              + {preset.name}
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
          <h3 className="mb-4 text-sm font-extrabold uppercase tracking-wide text-[#1C1E21]">
            Weekly Staples ({idealItems.length})
          </h3>
          {idealItems.length === 0 ? (
            <p className="py-10 text-center text-sm font-medium text-[#686B78]">
              No staples configured yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#F2F3F5]">
              {idealItems.map((item) => (
                <li
                  key={`${item.name}-${item.unit ?? ""}`}
                  className="flex items-center justify-between py-3 text-sm"
                >
                  <div>
                    <span className="font-bold capitalize text-[#1C1E21]">{item.name}</span>
                    {item.quantity && (
                      <span className="ml-2 text-xs font-medium text-[#686B78]">
                        {item.quantity} {item.unit ?? ""}
                      </span>
                    )}
                    {item.healthy_swap && (
                      <span className="ml-2 rounded-full bg-[#EBF7F3] px-2 py-0.5 text-[11px] font-bold text-[#0B7A5C]">
                        Swap: {item.healthy_swap}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRemoveItem(item.name, item.unit ?? "")}
                    className="rounded-lg p-1.5 text-[#8E929E] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition cursor-pointer"
                    title="Remove staple"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1C1E21]">
              Live Fridge Gap Audit
            </h3>
            {comparison && <DecisionBadge decision={comparison.decision} />}
          </div>
          {!comparison ? (
            <p className="text-sm text-[#686B78]">Loading comparison...</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-[#F8F9FA] p-4">
                  <span className="font-bold uppercase text-[#686B78]">Gap Risk</span>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1C1E21]">
                    {comparison.risk_score}/100
                  </p>
                </div>
                <div className="rounded-2xl bg-[#EBF7F3] p-4">
                  <span className="font-bold uppercase text-[#0B7A5C]">Missing Items</span>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#0B7A5C]">
                    {comparison.missing_items.length}
                  </p>
                </div>
              </div>

              {comparison.missing_items.length > 0 ? (
                <div>
                  <p className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
                    Needed This Week
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {comparison.missing_items.map((item) => (
                      <span
                        key={item.name}
                        className="rounded-full bg-[#EBF7F3] px-3 py-1 text-xs font-bold capitalize text-[#0B7A5C]"
                      >
                        {item.name}
                        {item.quantity ? ` (${item.quantity} ${item.unit ?? ""})` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="rounded-2xl bg-[#EBF7F3] px-4 py-3 text-xs font-bold text-[#0B7A5C]">
                  Your fridge currently covers every configured weekly staple.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
