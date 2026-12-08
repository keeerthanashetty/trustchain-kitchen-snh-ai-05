import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  ArrowRight,
  Camera,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  UploadCloud,
  X,
} from "lucide-react";
import type { SpoilageItem, VisionScanResponse } from "../types";

interface Props {
  items: SpoilageItem[];
  loading: boolean;
  isScanning: boolean;
  lastScanResult: VisionScanResponse | null;
  externalSearchQuery?: string;
  onScanImage: (file: File, provider: string) => Promise<void>;
  onAddToIdeal: (item: SpoilageItem) => Promise<void>;
  onGoToRecipes: () => void;
}

export function FridgeSpoilageView({
  items,
  loading,
  isScanning,
  lastScanResult,
  externalSearchQuery,
  onScanImage,
  onAddToIdeal,
  onGoToRecipes,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [provider, setProvider] = useState("gemini");
  const [urgencyFilter, setUrgencyFilter] = useState<"all" | "urgent" | "soon" | "fresh">("all");
  const [aisleFilter, setAisleFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [addedItemKey, setAddedItemKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof externalSearchQuery === "string") {
      setSearchQuery(externalSearchQuery);
    }
  }, [externalSearchQuery]);

  const urgentCount = items.filter((i) => i.urgency === "urgent").length;
  const soonCount = items.filter((i) => i.urgency === "soon").length;
  const freshCount = items.filter((i) => i.urgency === "fresh").length;

  const inferAisle = (item: SpoilageItem): string => {
    if (item.category) return item.category.toLowerCase();
    const n = item.name.toLowerCase();
    if (/(broccoli|spinach|garlic|tomato|carrot|onion|pepper|lettuce)/.test(n)) return "vegetables";
    if (/(apple|banana|berry|strawberr|avocado|lemon)/.test(n)) return "fruits";
    if (/(chicken|egg|paneer|tofu|fish|salmon)/.test(n)) return "proteins";
    if (/(milk|cheese|yogurt|cream|butter)/.test(n)) return "dairy";
    return "staples";
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (urgencyFilter !== "all" && item.urgency !== urgencyFilter) return false;
      if (aisleFilter !== "all" && inferAisle(item) !== aisleFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, urgencyFilter, aisleFilter, searchQuery]);

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    // Automatically scan the uploaded fridge photo and add detected items
    void onScanImage(file, provider);
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFileChosen(file);
  };

  const handleRescan = async () => {
    if (!selectedFile || isScanning) return;
    await onScanImage(selectedFile, provider);
  };

  const handleAddIdeal = async (item: SpoilageItem) => {
    const key = `${item.name}-${item.unit ?? ""}`;
    await onAddToIdeal(item);
    setAddedItemKey(key);
    window.setTimeout(() => {
      setAddedItemKey((cur) => (cur === key ? null : cur));
    }, 1800);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1A1416]">
            Your Fridge &amp; Pantry
          </h2>
          <p className="mt-1 text-sm font-medium text-[#686B78]">
            Upload a photo of your fridge to scan, detect, and add your available ingredients.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToRecipes}
          className="inline-flex items-center gap-2 rounded-xl bg-[#7A162E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#5E1023] transition cursor-pointer"
        >
          See Recipes
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Scanner Card */}
      <section
        id="fridge-scanner"
        className="rounded-3xl border border-[#E6E8EC] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.03)]"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#7A162E]">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-[#1A1416]">
                Fridge Photo Scanner
              </h2>
              <p className="text-xs font-medium text-[#686B78]">
                Drop or select a fridge photo — items are detected &amp; added automatically
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {lastScanResult && (
              <span className="rounded-full bg-[#FFF1F2] px-3 py-1 text-[11px] font-bold uppercase text-[#7A162E]">
                {lastScanResult.provider_used}
              </span>
            )}
            <select
              aria-label="Vision model"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="rounded-xl border border-[#E4E6EB] bg-white px-3 py-2 text-xs font-bold text-[#1A1416] focus:border-[#7A162E] focus:outline-none"
            >
              <option value="gemini">Gemini Vision</option>
              <option value="ollama">Ollama Vision</option>
              <option value="mock">Offline Vision</option>
            </select>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(e) => handleFileChosen(e.target.files?.[0] ?? null)}
          className="hidden"
        />

        {/* Compact Drag-and-Drop Bar */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed px-4 py-3 transition ${
            isDragging
              ? "border-[#7A162E] bg-[#FFF1F2]"
              : "border-[#E4E6EB] bg-[#F8F9FA] hover:border-[#7A162E]/50"
          }`}
        >
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-1 min-w-[200px] items-center gap-3 cursor-pointer"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF1F2] text-[#7A162E]">
              <UploadCloud className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#1A1416]">
                {selectedFile
                  ? `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)`
                  : "Drop fridge photo here or click to upload (JPG, PNG, WebP)"}
              </p>
              <p className="text-[11px] text-[#686B78]">
                {selectedFile
                  ? "Click to upload another photo & add more items"
                  : "Automatically scans & adds detected items to your fridge"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isScanning}
              className="rounded-xl bg-[#7A162E] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#5E1023] disabled:opacity-50 transition cursor-pointer"
            >
              {selectedFile ? "Upload Another" : "Choose Photo"}
            </button>

            {selectedFile && (
              <>
                <button
                  type="button"
                  onClick={() => void handleRescan()}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#D9DCE2] bg-white px-3 py-2 text-xs font-bold text-[#1A1416] hover:bg-[#F2F3F5] disabled:opacity-50 transition cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`} />
                  Rescan
                </button>
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#686B78] hover:bg-[#FFE4E6] hover:text-[#7A162E] disabled:opacity-50 transition cursor-pointer"
                  title="Clear preview"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Large Prominent Image Preview + Side Detected Items Panel */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7">
            {previewUrl ? (
              <div className="relative h-full overflow-hidden rounded-2xl border border-[#E6E8EC] bg-[#14171A]/95">
                <img
                  src={previewUrl}
                  alt="Fridge preview"
                  className="h-80 w-full object-contain sm:h-96"
                />
                {isScanning && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#4A0B1B]/45 backdrop-blur-[1px]">
                    <div className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-xs font-extrabold text-[#7A162E] shadow-xl">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Scanning photo &amp; detecting ingredients...
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="flex h-72 sm:h-80 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#D9DCE2] bg-[#F8F9FA] text-center text-xs text-[#686B78] hover:border-[#7A162E]/40 transition"
              >
                <Camera className="mb-2 h-8 w-8 text-[#7A162E]/60" />
                <p className="font-bold text-[#1A1416]">Large fridge photo preview appears here</p>
                <p className="mt-1">Upload any fridge shelf photo to detect and add ingredients</p>
              </div>
            )}
          </div>

          {/* Side Panel: Detected Items */}
          <div className="lg:col-span-5 flex flex-col rounded-2xl border border-[#E6E8EC] bg-[#F8F9FA] p-4">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6E8EC] pb-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1A1416]">
                Detected Items
              </h3>
              <span className="rounded-full bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[#7A162E]">
                {lastScanResult ? lastScanResult.usable_items.length : items.length} items
              </span>
            </div>

            {isScanning ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center text-xs font-semibold text-[#686B78]">
                <Loader2 className="h-5 w-5 animate-spin text-[#7A162E]" />
                <span>Identifying ingredients in your photo...</span>
              </div>
            ) : (lastScanResult ? lastScanResult.usable_items : items).length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center py-10 text-center text-xs text-[#686B78]">
                <p className="font-bold text-[#1A1416]">No items detected yet</p>
                <p className="mt-1">
                  Upload a fridge photo on the left and detected items will appear right here.
                </p>
              </div>
            ) : (
              <ul className="flex-1 space-y-2 overflow-y-auto max-h-72 pr-1">
                {(lastScanResult ? lastScanResult.usable_items : items).map((det, idx) => (
                  <li
                    key={`${det.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E6E8EC] bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-extrabold capitalize text-[#1A1416]">
                        {det.name}
                      </span>
                      <span className="text-[11px] font-medium text-[#686B78]">
                        {det.quantity ? `${det.quantity} ${det.unit ?? ""}` : "Detected"}
                        {det.category ? ` · ${det.category}` : ""}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-full bg-[#FFF1F2] px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-[#7A162E]">
                      {det.days_remaining}d left
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {lastScanResult && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#FFF1F2] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-[#1A1416]">
              <span className="font-extrabold text-[#7A162E]">SCAN COMPLETE:</span>
              <span className="tabular-nums">
                {lastScanResult.usable_items.length} item(s) detected &amp; added:
              </span>
              <span className="font-bold capitalize text-[#7A162E]">
                {lastScanResult.usable_items.map((u) => u.name).join(", ")}
              </span>
            </div>
            {lastScanResult.provider_warning && (
              <span className="font-medium text-[#92400E]">
                {lastScanResult.provider_warning}
              </span>
            )}
          </div>
        )}
      </section>

      {/* Active Inventory */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
            Grocery Aisles:
          </span>
          {(
            [
              { id: "all", label: "All Aisles" },
              { id: "vegetables", label: "Fresh Vegetables" },
              { id: "proteins", label: "Meat & Proteins" },
              { id: "dairy", label: "Dairy & Eggs" },
              { id: "fruits", label: "Fresh Fruits" },
              { id: "staples", label: "Pantry & Grains" },
            ] as const
          ).map((aisle) => {
            const active = aisleFilter === aisle.id;
            return (
              <button
                key={aisle.id}
                type="button"
                onClick={() => setAisleFilter(aisle.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "border-[#7A162E] bg-[#FFF1F2] text-[#7A162E]"
                    : "border-[#E6E8EC] bg-white text-[#4A4E5A] hover:border-[#7A162E]/40 hover:text-[#1A1416]"
                }`}
              >
                {aisle.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "all", label: `All Items (${items.length})` },
                { id: "urgent", label: `Use in 2d (${urgentCount})` },
                { id: "soon", label: `3–5 Days (${soonCount})` },
                { id: "fresh", label: `Crisp (${freshCount})` },
              ] as const
            ).map((pill) => {
              const active = urgencyFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setUrgencyFilter(pill.id)}
                  className={`rounded-full px-4 py-2 text-xs font-bold tabular-nums transition cursor-pointer ${
                    active
                      ? "bg-[#7A162E] text-white"
                      : "border border-[#E6E8EC] bg-white text-[#4A4E5A] hover:bg-[#F8F9FA]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8E929E]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items..."
              className="w-full rounded-xl border border-[#E4E6EB] bg-white py-2 pl-8 pr-3 text-xs font-semibold text-[#1A1416] placeholder:text-[#8E929E] focus:border-[#7A162E] focus:outline-none"
            />
          </div>
        </div>

        {loading && items.length === 0 ? (
          <div className="rounded-3xl bg-white p-12 text-center text-sm font-medium text-[#686B78]">
            Loading fridge inventory...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-3xl border border-[#E6E8EC] bg-white p-10 text-center text-sm font-medium text-[#686B78]">
            {items.length === 0
              ? "Your fridge is empty. Upload a fridge photo above to scan & add your items."
              : "No items match your current filter."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredItems.map((item) => {
              const key = `${item.name}-${item.unit ?? ""}`;
              const isAdded = addedItemKey === key;
              const urgencyBadge =
                item.urgency === "urgent"
                  ? "bg-[#FEF3C7] text-[#92400E]"
                  : item.urgency === "soon"
                    ? "bg-[#FFE4E6] text-[#7A162E]"
                    : "bg-[#FFF1F2] text-[#7A162E]";

              return (
                <article
                  key={key}
                  className="flex flex-col justify-between rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold capitalize text-[#1A1416]">
                          {item.name}
                        </h3>
                        <p className="mt-0.5 text-xs font-semibold text-[#686B78]">
                          {item.quantity ? `${item.quantity} ${item.unit ?? ""}` : "In stock"}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tabular-nums ${urgencyBadge}`}
                      >
                        {item.days_remaining}d left
                      </span>
                    </div>

                    {item.storage_tip && (
                      <p className="text-xs leading-relaxed text-[#686B78]">{item.storage_tip}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleAddIdeal(item)}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E6E8EC] bg-[#F8F9FA] px-3 py-2 text-xs font-bold text-[#1A1416] hover:border-[#7A162E] hover:bg-[#FFF1F2] hover:text-[#7A162E] transition cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isAdded ? "Added to Weekly Plan" : "Add to Weekly"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
