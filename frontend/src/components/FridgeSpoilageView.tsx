import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertOctagon,
  ArrowRight,
  Camera,
  ListPlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import type { GroceryItem, SpoilageItem, VisionScanResponse } from "../types";

interface Props {
  items: SpoilageItem[];
  spoiledItems: SpoilageItem[];
  loading: boolean;
  isScanning: boolean;
  lastScanResult: VisionScanResponse | null;
  externalSearchQuery?: string;
  onScanImage: (file: File, autoReconcileSpoiled: boolean, provider: string) => Promise<void>;
  onAddToIdeal: (item: SpoilageItem) => Promise<void>;
  onReconcileSpoiled: (items: GroceryItem[], sourceLabel: string) => Promise<void>;
  onGoToRecipes: () => void;
  onGoToCompare: () => void;
}

function createSampleFridgeFile(): Promise<File> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 300;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#0B7A5C";
      ctx.fillRect(0, 0, 480, 300);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(24, 24, 432, 252);
      ctx.fillStyle = "#0B7A5C";
      ctx.font = "bold 18px sans-serif";
      ctx.fillText("TRUSTCHAIN FRIDGE SCAN", 44, 68);
      ctx.fillStyle = "#1C1E21";
      ctx.font = "14px sans-serif";
      ctx.fillText("Fresh: Broccoli, Chicken Breast, Garlic, Brown Rice", 44, 118);
      ctx.fillStyle = "#DC2626";
      ctx.fillText("Spoiled detected: Spinach, Strawberries", 44, 158);
    }
    canvas.toBlob((blob) => {
      const safeBlob = blob ?? new Blob(["demo-fridge"], { type: "image/png" });
      resolve(new File([safeBlob], "demo_fridge_scan.png", { type: "image/png" }));
    }, "image/png");
  });
}

export function FridgeSpoilageView({
  items,
  spoiledItems,
  loading,
  isScanning,
  lastScanResult,
  externalSearchQuery,
  onScanImage,
  onAddToIdeal,
  onReconcileSpoiled,
  onGoToRecipes,
  onGoToCompare,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [autoReconcile, setAutoReconcile] = useState(true);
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

  const handleScanClick = async () => {
    if (!selectedFile || isScanning) return;
    await onScanImage(selectedFile, autoReconcile, provider);
  };

  const handleDemoScan = async () => {
    if (isScanning) return;
    const demoFile = await createSampleFridgeFile();
    handleFileChosen(demoFile);
    await onScanImage(demoFile, autoReconcile, provider);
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
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">
            Your Fridge &amp; Pantry
          </h2>
          <p className="mt-1 text-sm font-medium text-[#686B78]">
            Scan a photo of your shelves to sync fresh items and automatically queue spoiled replacements.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToRecipes}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0B7A5C] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#09634A] transition cursor-pointer"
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
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EBF7F3] text-[#0B7A5C]">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-[#1C1E21]">
                Fridge Photo Scanner
              </h2>
              <p className="text-xs font-medium text-[#686B78]">
                Upload JPG, PNG, or WebP to detect fresh stock &amp; flag spoiled items
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {lastScanResult && (
              <span className="rounded-full bg-[#EBF7F3] px-3 py-1 text-[11px] font-bold uppercase text-[#0B7A5C]">
                {lastScanResult.provider_used}
              </span>
            )}
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void handleDemoScan()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#EBF7F3] px-3.5 py-2 text-xs font-bold text-[#0B7A5C] hover:bg-[#D5EFE6] disabled:opacity-50 transition cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Try Demo Scan
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(e) => handleFileChosen(e.target.files?.[0] ?? null)}
          className="hidden"
        />

        {previewUrl && selectedFile ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E6E8EC] bg-[#F8F9FA] px-4 py-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="h-4 w-4 shrink-0 text-[#0B7A5C]" />
                <span className="truncate font-bold text-[#1C1E21]">
                  {selectedFile.name}
                </span>
                <span className="shrink-0 text-[#686B78] tabular-nums">
                  ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isScanning}
                  className="rounded-lg border border-[#D9DCE2] bg-white px-2.5 py-1 font-bold text-[#1C1E21] hover:bg-[#F2F3F5] disabled:opacity-50 transition cursor-pointer"
                >
                  Change photo
                </button>
                <button
                  type="button"
                  onClick={clearSelectedFile}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-[#686B78] hover:bg-[#FEE2E2] hover:text-[#DC2626] disabled:opacity-50 transition cursor-pointer"
                  title="Remove selected image"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-8 relative overflow-hidden rounded-2xl border border-[#E6E8EC] bg-[#F8F9FA]">
                <img
                  src={previewUrl}
                  alt="Fridge preview"
                  className="h-64 w-full object-contain sm:h-72"
                />
                {isScanning && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#1C1E21]/40 backdrop-blur-[1px]">
                    <div className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs font-extrabold text-[#0B7A5C] shadow-lg">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing fridge shelves...
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 flex flex-col justify-between gap-4 rounded-2xl border border-[#E6E8EC] bg-[#F8F9FA] p-4">
                <div className="space-y-3">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#686B78]">
                    Scan Settings
                  </p>
                  <label className="flex items-center gap-2 text-xs font-medium text-[#4A4E5A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoReconcile}
                      onChange={(e) => setAutoReconcile(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[#0B7A5C]"
                    />
                    Auto-add rotten items to shopping list
                  </label>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#686B78]">
                      Vision Model
                    </label>
                    <select
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      className="w-full rounded-xl border border-[#E4E6EB] bg-white px-3 py-2 text-xs font-bold text-[#1C1E21] focus:border-[#0B7A5C] focus:outline-none"
                    >
                      <option value="gemini">Gemini Vision</option>
                      <option value="ollama">Ollama Vision</option>
                      <option value="mock">Demo Vision</option>
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!selectedFile || isScanning}
                  onClick={() => void handleScanClick()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B7A5C] px-4 py-3 text-xs font-extrabold text-white shadow-sm hover:bg-[#09634A] disabled:cursor-not-allowed disabled:opacity-40 transition cursor-pointer"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Scanning...
                    </>
                  ) : (
                    "Scan & Sync Fridge"
                  )}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`lg:col-span-7 flex min-h-[168px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                isDragging
                  ? "border-[#0B7A5C] bg-[#EBF7F3]"
                  : "border-[#E4E6EB] bg-[#F8F9FA] hover:border-[#0B7A5C]/60 hover:bg-[#F3FAF7]"
              }`}
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EBF7F3] text-[#0B7A5C]">
                <UploadCloud className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-bold text-[#1C1E21]">
                Drop your fridge photo here, or click to browse
              </p>
              <p className="mt-1 text-xs text-[#686B78]">
                Supports JPG, PNG, and WebP photos
              </p>
            </div>

            <div className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-2xl border border-[#E6E8EC] bg-[#F8F9FA] p-4">
              <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-dashed border-[#D9DCE2] bg-white text-xs text-[#8E929E]">
                <Camera className="mb-1.5 h-5 w-5" />
                Image preview appears here
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2 text-xs font-medium text-[#4A4E5A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoReconcile}
                    onChange={(e) => setAutoReconcile(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#0B7A5C]"
                  />
                  Auto-add rotten items to shopping list
                </label>

                <div className="flex items-center gap-2">
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                    className="rounded-xl border border-[#E4E6EB] bg-white px-3 py-2 text-xs font-bold text-[#1C1E21] focus:border-[#0B7A5C] focus:outline-none"
                  >
                    <option value="gemini">Gemini Vision</option>
                    <option value="ollama">Ollama Vision</option>
                    <option value="mock">Demo Vision</option>
                  </select>
                  <button
                    type="button"
                    disabled={!selectedFile || isScanning}
                    onClick={() => void handleScanClick()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B7A5C] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#09634A] disabled:cursor-not-allowed disabled:opacity-40 transition cursor-pointer"
                  >
                    Scan &amp; Sync Fridge
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {lastScanResult && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#EBF7F3] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-semibold text-[#1C1E21]">
              <span className="text-[#0B7A5C]">SCAN COMPLETE:</span>
              <span className="tabular-nums">{lastScanResult.usable_items.length} fresh synced</span>
              <span>&middot;</span>
              <span className="tabular-nums text-[#DC2626]">
                {lastScanResult.spoiled_items.length} rotten flagged
              </span>
              {lastScanResult.replacement_shopping_list && lastScanResult.spoiled_items.length > 0 && (
                <>
                  <span>&middot;</span>
                  <button
                    type="button"
                    onClick={onGoToCompare}
                    className="font-bold text-[#0B7A5C] underline cursor-pointer"
                  >
                    Rotten items added to Shopping List &rarr;
                  </button>
                </>
              )}
              {lastScanResult.provider_warning && (
                <span className="text-[#686B78]">({lastScanResult.provider_warning})</span>
              )}
            </div>
            <button
              type="button"
              onClick={onGoToRecipes}
              className="inline-flex items-center gap-1 font-extrabold text-[#0B7A5C] hover:underline cursor-pointer"
            >
              Cook fresh items
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Spoiled / Discard & Replace */}
      {spoiledItems.length > 0 && (
        <section className="rounded-[28px] border border-[#FECACA] bg-[#FEF2F2] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#DC2626] text-white">
                <AlertOctagon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-[#7F1D1D]">
                  SPOILED — DISCARD &amp; REPLACE ({spoiledItems.length})
                </h3>
                <p className="text-xs font-medium text-[#B91C1C]">
                  Automatically excluded from recipe recommendations.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void onReconcileSpoiled(
                  spoiledItems.map((s) => ({
                    name: s.name,
                    quantity: s.quantity,
                    unit: s.unit,
                    category: s.category,
                  })),
                  "Spoiled replacement"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C] transition cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5" />
              Add All Spoiled to Weekly List
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {spoiledItems.map((item, idx) => (
              <div
                key={`${item.name}-${idx}`}
                className="rounded-2xl bg-white p-4 text-xs shadow-2xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold capitalize text-[#1C1E21]">
                    {item.name}
                  </span>
                  <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#DC2626]">
                    Rotten
                  </span>
                </div>
                {item.spoilage_cues && item.spoilage_cues.length > 0 && (
                  <p className="font-medium text-[#686B78]">{item.spoilage_cues.join(" · ")}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Fresh Inventory */}
      <section className="space-y-5">
        {/* Grocery Aisles Strip (Instamart-style clean category row) */}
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
                    ? "border-[#0A6847] bg-[#ECFDF5] text-[#065F46]"
                    : "border-[#E6E8EC] bg-white text-[#4A4E5A] hover:border-[#0A6847]/40 hover:text-[#14171A]"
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
                { id: "all", label: `All Fresh (${items.length})` },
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
                      ? "bg-[#111111] text-white"
                      : "bg-white text-[#686B78] shadow-2xs hover:text-[#1C1E21]"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-[#8E929E]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items..."
              className="w-full rounded-full border border-[#E4E6EB] bg-white py-2 pl-10 pr-4 text-xs font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="rounded-[28px] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
            Loading fridge inventory...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-[28px] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
            No matching fresh items in your fridge.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredItems.map((item) => {
              const key = `${item.name}-${item.unit ?? ""}`;
              const isJustAdded = addedItemKey === key;
              const barPercent = Math.min(
                100,
                Math.max(10, Math.round((item.days_remaining / 14) * 100))
              );
              const barColor =
                item.urgency === "urgent"
                  ? "bg-[#DC2626]"
                  : item.urgency === "soon"
                    ? "bg-[#D97706]"
                    : "bg-[#0B7A5C]";

              return (
                <div
                  key={key}
                  className="flex flex-col justify-between rounded-[24px] bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] transition hover:-translate-y-0.5 hover:shadow-[0_8px_28px_rgba(0,0,0,0.07)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-base font-extrabold capitalize text-[#1C1E21]">
                          {item.name}
                        </h4>
                        <p className="mt-0.5 text-xs font-medium text-[#686B78]">
                          {item.quantity ? `${item.quantity} ${item.unit ?? ""}` : "In stock"}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular-nums ${
                          item.urgency === "urgent"
                            ? "bg-[#FEF2F2] text-[#DC2626]"
                            : item.urgency === "soon"
                              ? "bg-[#FEF9EC] text-[#A16207]"
                              : "bg-[#EBF7F3] text-[#0B7A5C]"
                        }`}
                      >
                        {item.days_remaining}d left
                      </span>
                    </div>

                    <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F2F3F5]">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${barPercent}%` }}
                      />
                    </div>

                    <p className="mt-3 text-xs font-medium text-[#686B78]">
                      {item.spoilage_cues && item.spoilage_cues.length > 0
                        ? item.spoilage_cues.join(" · ")
                        : item.storage_tip}
                    </p>
                  </div>

                  <div className="mt-4 flex justify-end border-t border-[#F4F5F7] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleAddIdeal(item)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer ${
                        isJustAdded
                          ? "bg-[#EBF7F3] text-[#0B7A5C]"
                          : "bg-[#F4F5F7] text-[#1C1E21] hover:bg-[#EBF7F3] hover:text-[#0B7A5C]"
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {isJustAdded ? "Added" : "Add to Weekly"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
