import { useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Plus,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { getFoodEmoji } from "../foodIcons";
import type { SpoilageItem } from "../types";

interface Box1FridgeScanProps {
  activeItems: SpoilageItem[];
  disabledNames: Set<string>;
  spoiledItems: SpoilageItem[];
  previewUrl: string | null;
  previewFileName: string | null;
  isScanning: boolean;
  scanProvider: string | null;
  scanWarning: string | null;
  selectedModel: "auto" | "gemini" | "ollama" | "mock";
  onSelectModel: (model: "auto" | "gemini" | "ollama" | "mock") => void;
  onSelectAndScanFile: (file: File) => void;
  onRunDemoScan: () => void;
  onRescanCurrent: () => void;
  onToggleItem: (name: string) => void;
  onRemoveItem: (name: string) => void;
  onAddManualItem: (name: string) => void;
}

export function Box1FridgeScan({
  activeItems,
  disabledNames,
  spoiledItems,
  previewUrl,
  previewFileName,
  isScanning,
  scanProvider,
  scanWarning,
  selectedModel,
  onSelectModel,
  onSelectAndScanFile,
  onRunDemoScan,
  onRescanCurrent,
  onToggleItem,
  onRemoveItem,
  onAddManualItem,
}: Box1FridgeScanProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [manualInput, setManualInput] = useState("");

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    onSelectAndScanFile(file);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    onAddManualItem(trimmed);
    setManualInput("");
  };

  const enabledCount = activeItems.filter(
    (item) => !disabledNames.has(item.name.trim().toLowerCase())
  ).length;

  return (
    <section className="flex flex-col rounded-3xl border-2 border-emerald-200/90 bg-white/95 p-5 shadow-lg shadow-emerald-900/5 transition-all duration-300 hover:shadow-xl hover:shadow-emerald-900/10">
      {/* Box Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 text-lg font-extrabold text-white shadow-md shadow-emerald-500/25">
            1
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900">
              Fridge Scan &amp; Detection
            </h2>
            <p className="text-xs font-medium text-emerald-700">
              Upload a fridge photo &amp; toggle detected ingredients
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          {enabledCount} active
        </span>
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Compact Upload Bar (shrinks even slimmer once an image is selected) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition-all ${
          isDragging
            ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-300"
            : "border-emerald-200 bg-gradient-to-r from-emerald-50/80 to-lime-50/70"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isScanning}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            {previewUrl ? "Change Photo" : "Upload Fridge Photo"}
          </button>

          <button
            type="button"
            onClick={onRunDemoScan}
            disabled={isScanning}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition-all hover:bg-amber-100 active:scale-[0.98] disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            Demo Scan
          </button>

          {previewUrl && previewFileName && (
            <button
              type="button"
              onClick={onRescanCurrent}
              disabled={isScanning}
              title="Rescan current photo"
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? "animate-spin" : ""}`} />
              Rescan
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!previewUrl && (
            <span className="hidden sm:inline-block rounded-lg bg-white/80 px-2 py-1 text-[11px] font-semibold text-zinc-500 border border-zinc-200/70">
              JPG · PNG · WebP
            </span>
          )}
          <select
            aria-label="Vision model"
            value={selectedModel}
            onChange={(e) =>
              onSelectModel(e.target.value as "auto" | "gemini" | "ollama" | "mock")
            }
            className="rounded-xl border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 outline-none focus:border-emerald-500"
          >
            <option value="auto">Auto Vision</option>
            <option value="gemini">Gemini Vision</option>
            <option value="ollama">Ollama Vision</option>
            <option value="mock">Demo Vision</option>
          </select>
        </div>
      </div>

      {/* Large, Prominent Image Preview Container */}
      {previewUrl ? (
        <div className="relative mb-4 overflow-hidden rounded-2xl border-2 border-emerald-200 bg-zinc-900/95 shadow-inner">
          <img
            src={previewUrl}
            alt={previewFileName ?? "Uploaded fridge preview"}
            className="h-72 w-full object-contain sm:h-80 transition-opacity duration-300"
          />

          {/* Top-left filename pill */}
          {previewFileName && (
            <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
              <Camera className="h-3 w-3 text-emerald-400" />
              <span className="max-w-[180px] truncate">{previewFileName}</span>
            </div>
          )}

          {/* Provider badge */}
          {scanProvider && !isScanning && (
            <div className="absolute right-3 top-3 rounded-full bg-emerald-600/90 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
              {scanProvider}
            </div>
          )}

          {/* Smooth Animated Scanning Overlay */}
          {isScanning && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-emerald-950/45 backdrop-blur-[2px]">
              <div className="animate-scan-sweep absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_18px_4px_rgba(52,211,153,0.8)]" />
              <div className="relative z-10 flex items-center gap-2.5 rounded-2xl bg-white/95 px-4 py-2.5 text-sm font-bold text-emerald-800 shadow-xl">
                <span className="text-xl animate-float-slow">🥦</span>
                <span>Scanning fridge ingredients...</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="group mb-4 flex h-48 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 bg-gradient-to-br from-emerald-50/70 via-white to-amber-50/60 p-4 text-center transition-all hover:border-emerald-500 hover:bg-emerald-50/60 cursor-pointer"
        >
          <div className="flex items-center gap-2 text-3xl">
            <span className="animate-float-slow">🥬</span>
            <span className="animate-float-slow" style={{ animationDelay: "0.4s" }}>
              🍅
            </span>
            <span className="animate-float-slow" style={{ animationDelay: "0.8s" }}>
              🥚
            </span>
          </div>
          <span className="text-sm font-bold text-zinc-800 group-hover:text-emerald-700">
            Click or drop your fridge photo here
          </span>
          <span className="text-xs text-zinc-500">
            Or click <strong className="text-amber-700">Demo Scan</strong> above for an instant preview
          </span>
        </button>
      )}

      {scanWarning && (
        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          {scanWarning}
        </div>
      )}

      {/* Interactive Detected Ingredient Tags */}
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
          Detected Ingredients (click to toggle)
        </h3>
        <span className="text-[11px] font-semibold text-zinc-400">
          {activeItems.length} total
        </span>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {activeItems.length === 0 ? (
          <p className="text-xs text-zinc-500 italic">
            No ingredients detected yet. Upload a photo or add items below.
          </p>
        ) : (
          activeItems.map((item) => {
            const key = item.name.trim().toLowerCase();
            const isEnabled = !disabledNames.has(key);
            const isUrgent = item.urgency === "urgent" || item.urgency === "soon";
            return (
              <div
                key={item.name}
                className={`animate-pop-in group inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all duration-200 ${
                  isEnabled
                    ? isUrgent
                      ? "border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 text-amber-900 shadow-sm hover:-translate-y-0.5"
                      : "border-emerald-300 bg-gradient-to-r from-emerald-50 to-green-50 text-emerald-900 shadow-sm hover:-translate-y-0.5"
                    : "border-dashed border-zinc-300 bg-zinc-100/80 text-zinc-400 line-through"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onToggleItem(item.name)}
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                  title={isEnabled ? "Click to exclude from recipes & restock check" : "Click to include"}
                >
                  <span className="text-sm">{getFoodEmoji(item.name)}</span>
                  <span className="capitalize">{item.name}</span>
                  {item.quantity && (
                    <span className="text-[10px] font-semibold opacity-70">
                      ({item.quantity}
                      {item.unit ? ` ${item.unit}` : ""})
                    </span>
                  )}
                  {isEnabled && <Check className="h-3 w-3 text-emerald-600" />}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.name)}
                  aria-label={`Remove ${item.name}`}
                  className="ml-0.5 rounded-full p-0.5 text-zinc-400 hover:bg-rose-100 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Quick Add Ingredient */}
      <form onSubmit={handleManualSubmit} className="mt-auto flex gap-2">
        <input
          type="text"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          placeholder="Add missed item (e.g. eggs, milk)..."
          className="flex-1 rounded-xl border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs font-medium text-zinc-800 placeholder:text-zinc-400 outline-none focus:border-emerald-500 focus:bg-white"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </form>

      {/* Compact Spoiled Alert */}
      {spoiledItems.length > 0 && (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50/90 px-3 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <span className="font-bold">Spoiled excluded: </span>
            <span>{spoiledItems.map((s) => s.name).join(", ")}</span>
          </div>
        </div>
      )}
    </section>
  );
}
