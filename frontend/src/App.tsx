import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowRight, CheckCircle2, Sparkles, UtensilsCrossed } from "lucide-react";
import { api } from "./api";
import { Box1FridgeScan } from "./components/Box1FridgeScan";
import { Box2StrictRecipes } from "./components/Box2StrictRecipes";
import { Box3WeeklyRestock } from "./components/Box3WeeklyRestock";
import {
  HealthGraphSection,
  type DateRangePreset,
} from "./components/HealthGraphSection";
import type {
  GroceryItem,
  HealthTrackerResponse,
  SpoilageItem,
  StrictRecipe,
} from "./types";

function formatLocalIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getPresetDates(preset: Exclude<DateRangePreset, "custom">): {
  start: string;
  end: string;
} {
  const end = new Date();
  const start = new Date(end);
  const daysBack = preset === "7d" ? 6 : preset === "30d" ? 29 : 89;
  start.setDate(end.getDate() - daysBack);
  return {
    start: formatLocalIsoDate(start),
    end: formatLocalIsoDate(end),
  };
}

function createDemoFridgeFile(): Promise<File> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      resolve(new File(["demo"], "demo_fridge.png", { type: "image/png" }));
      return;
    }

    // Bright fridge interior background
    const bg = ctx.createLinearGradient(0, 0, 0, 640);
    bg.addColorStop(0, "#ecfdf5");
    bg.addColorStop(0.5, "#f8fafc");
    bg.addColorStop(1, "#fff7ed");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 960, 640);

    // Fridge shelves
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(40, 210, 880, 12);
    ctx.fillRect(40, 415, 880, 12);

    const items = [
      { x: 130, y: 120, emoji: "🥦", label: "Broccoli", color: "#dcfce7" },
      { x: 340, y: 120, emoji: "🍗", label: "Chicken Breast", color: "#ffedd5" },
      { x: 560, y: 120, emoji: "🥛", label: "Milk", color: "#e0f2fe" },
      { x: 770, y: 120, emoji: "🥚", label: "Eggs", color: "#fef3c7" },
      { x: 160, y: 325, emoji: "🥬", label: "Spinach", color: "#d1fae5" },
      { x: 400, y: 325, emoji: "🧄", label: "Garlic", color: "#f3f4f6" },
      { x: 640, y: 325, emoji: "🍅", label: "Tomatoes", color: "#fee2e2" },
      { x: 820, y: 325, emoji: "🥑", label: "Avocado", color: "#ecfccb" },
      { x: 240, y: 525, emoji: "🍚", label: "Brown Rice", color: "#fef9c3" },
      { x: 520, y: 525, emoji: "🫒", label: "Olive Oil", color: "#ecfccb" },
      { x: 760, y: 525, emoji: "🧀", label: "Cheese", color: "#fef3c7" },
    ];

    for (const item of items) {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.roundRect(item.x - 80, item.y - 58, 160, 112, 22);
      ctx.fill();

      ctx.font = "46px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(item.emoji, item.x, item.y + 4);

      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 16px sans-serif";
      ctx.fillText(item.label, item.x, item.y + 38);
    }

    canvas.toBlob((blob) => {
      resolve(
        new File([blob ?? "demo"], "demo_fridge.png", { type: "image/png" })
      );
    }, "image/png");
  });
}

export default function App() {
  const [householdId, setHouseholdId] = useState("default");
  const [activeItems, setActiveItems] = useState<SpoilageItem[]>([]);
  const [disabledNames, setDisabledNames] = useState<Set<string>>(new Set());
  const [spoiledItems, setSpoiledItems] = useState<SpoilageItem[]>([]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string | null>(null);
  const lastFileRef = useRef<File | null>(null);

  const [selectedModel, setSelectedModel] = useState<
    "auto" | "gemini" | "ollama" | "mock"
  >("auto");
  const [isScanning, setIsScanning] = useState(false);
  const [scanProvider, setScanProvider] = useState<string | null>(null);
  const [scanWarning, setScanWarning] = useState<string | null>(null);

  const [strictRecipes, setStrictRecipes] = useState<StrictRecipe[]>([]);
  const [loadingRecipes, setLoadingRecipes] = useState(false);

  const [staples, setStaples] = useState<GroceryItem[]>([]);
  const [healthPreset, setHealthPreset] = useState<DateRangePreset>("30d");
  const initialRange = useMemo(() => getPresetDates("30d"), []);
  const [healthStartDate, setHealthStartDate] = useState(initialRange.start);
  const [healthEndDate, setHealthEndDate] = useState(initialRange.end);
  const [healthTracker, setHealthTracker] = useState<HealthTrackerResponse | null>(null);
  const [loadingTracker, setLoadingTracker] = useState(false);

  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );

  const showToast = useCallback((kind: "success" | "error", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const enabledItems = useMemo(
    () =>
      activeItems.filter(
        (item) => !disabledNames.has(item.name.trim().toLowerCase())
      ),
    [activeItems, disabledNames]
  );

  const fetchStrictRecipes = useCallback(
    async (hid: string, items: GroceryItem[]) => {
      if (items.length < 2) {
        setStrictRecipes([]);
        return;
      }
      setLoadingRecipes(true);
      try {
        const res = await api.getStrictRecipes(hid, items);
        setStrictRecipes(res.recipes);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Could not generate strict recipes"
        );
      } finally {
        setLoadingRecipes(false);
      }
    },
    [showToast]
  );

  const loadHousehold = useCallback(
    async (hid: string) => {
      try {
        const [spoilageRes, idealRes] = await Promise.all([
          api.getSpoilage(hid),
          api.getIdealInventory(hid),
        ]);
        setActiveItems(spoilageRes.items);
        setSpoiledItems(spoilageRes.spoiled_items);
        setDisabledNames(new Set());
        setStaples(idealRes.items);
        await fetchStrictRecipes(hid, spoilageRes.items);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Failed to load household data"
        );
      }
    },
    [fetchStrictRecipes, showToast]
  );

  const fetchHealthTracker = useCallback(
    async (hid: string, start: string, end: string) => {
      setLoadingTracker(true);
      try {
        const res = await api.getHealthTracker(hid, start, end);
        setHealthTracker(res);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Could not load health tracker"
        );
      } finally {
        setLoadingTracker(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadHousehold(householdId);
  }, [householdId, loadHousehold]);

  useEffect(() => {
    void fetchHealthTracker(householdId, healthStartDate, healthEndDate);
  }, [householdId, healthStartDate, healthEndDate, fetchHealthTracker]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const scanFile = async (file: File) => {
    lastFileRef.current = file;
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    setPreviewFileName(file.name);
    setIsScanning(true);
    setScanWarning(null);

    try {
      const providerParam =
        selectedModel === "auto" ? undefined : selectedModel;
      const res = await api.scanFridgeImage(
        householdId,
        file,
        false,
        providerParam
      );
      setScanProvider(res.provider_used);
      setScanWarning(res.provider_warning);
      setDisabledNames(new Set());

      const mappedUsable: SpoilageItem[] = res.usable_items.map((item) => ({
        ...item,
        urgency: item.freshness_status === "use_soon" ? "soon" : "fresh",
        storage_tip: "",
      }));
      const mappedSpoiled: SpoilageItem[] = res.spoiled_items.map((item) => ({
        ...item,
        urgency: "spoiled",
        storage_tip: "",
      }));

      setActiveItems(mappedUsable);
      setSpoiledItems(mappedSpoiled);
      await fetchStrictRecipes(householdId, mappedUsable);
      showToast(
        "success",
        `Detected ${mappedUsable.length} fresh ingredients in your fridge!`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Image scan failed"
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleRunDemoScan = async () => {
    const demoFile = await createDemoFridgeFile();
    await scanFile(demoFile);
  };

  const handleRescanCurrent = async () => {
    if (lastFileRef.current) {
      await scanFile(lastFileRef.current);
    }
  };

  const handleToggleItem = (name: string) => {
    const key = name.trim().toLowerCase();
    const next = new Set(disabledNames);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    setDisabledNames(next);
    const nextEnabled = activeItems.filter(
      (item) => !next.has(item.name.trim().toLowerCase())
    );
    void fetchStrictRecipes(householdId, nextEnabled);
  };

  const handleRemoveItem = async (name: string) => {
    const key = name.trim().toLowerCase();
    const remaining = activeItems.filter(
      (item) => item.name.trim().toLowerCase() !== key
    );
    setActiveItems(remaining);
    const nextDisabled = new Set(disabledNames);
    nextDisabled.delete(key);
    setDisabledNames(nextDisabled);

    const nextEnabled = remaining.filter(
      (item) => !nextDisabled.has(item.name.trim().toLowerCase())
    );
    void fetchStrictRecipes(householdId, nextEnabled);

    try {
      await api.updateInventory(householdId, remaining);
    } catch {
      // keep optimistic UI update
    }
  };

  const handleAddManualItem = async (name: string) => {
    const key = name.trim().toLowerCase();
    if (activeItems.some((i) => i.name.trim().toLowerCase() === key)) {
      const nextDisabled = new Set(disabledNames);
      nextDisabled.delete(key);
      setDisabledNames(nextDisabled);
      return;
    }
    const newItem: SpoilageItem = {
      name: name.trim(),
      quantity: "1",
      unit: "unit",
      days_remaining: 5,
      urgency: "fresh",
      storage_tip: "",
    };
    const updated = [...activeItems, newItem];
    setActiveItems(updated);
    const nextEnabled = updated.filter(
      (item) => !disabledNames.has(item.name.trim().toLowerCase())
    );
    void fetchStrictRecipes(householdId, nextEnabled);
    try {
      await api.updateInventory(householdId, updated);
    } catch {
      // ignore
    }
  };

  const handleAddStaple = async (name: string) => {
    try {
      const res = await api.addIdealInventoryItem(householdId, {
        name,
        quantity: "1",
        unit: "unit",
      });
      setStaples(res.items);
      showToast("success", `Added "${name}" to Weekly Staples.`);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not add weekly staple"
      );
    }
  };

  const handleRemoveStaple = async (name: string, unit?: string | null) => {
    try {
      const res = await api.removeIdealInventoryItem(
        householdId,
        name,
        unit ?? ""
      );
      setStaples(res.items);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not remove weekly staple"
      );
    }
  };

  const handleSelectHealthPreset = (nextPreset: DateRangePreset) => {
    setHealthPreset(nextPreset);
    if (nextPreset !== "custom") {
      const { start, end } = getPresetDates(nextPreset);
      setHealthStartDate(start);
      setHealthEndDate(end);
    }
  };

  const handleCustomDateChange = (start: string, end: string) => {
    setHealthPreset("custom");
    setHealthStartDate(start);
    setHealthEndDate(end);
  };

  const handleLogRecipe = async (recipe: StrictRecipe) => {
    try {
      const res = await api.logMeal(householdId, {
        meal_name: recipe.name,
        ingredients: recipe.ingredients.map((i) => i.name),
        nutrition: recipe.nutrition_per_serving,
        source: "recipe",
      });
      await fetchHealthTracker(householdId, healthStartDate, healthEndDate);
      showToast(
        "success",
        `Logged "${recipe.name}" — ${res.health_evaluation.classification} (${res.health_evaluation.score}%)`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not log recipe"
      );
    }
  };

  const handleLogCustomMeal = async (payload: {
    meal_name: string;
    ingredients: string[];
    date: string;
    source: "custom" | "fridge";
  }) => {
    try {
      const res = await api.logMeal(householdId, payload);
      await fetchHealthTracker(householdId, healthStartDate, healthEndDate);
      showToast(
        "success",
        `Logged "${payload.meal_name}" — ${res.health_evaluation.classification} (${res.health_evaluation.score}%)`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not log meal"
      );
    }
  };

  const handleDeleteLog = async (logId: string) => {
    try {
      await api.deleteMealLog(householdId, logId);
      await fetchHealthTracker(householdId, healthStartDate, healthEndDate);
      showToast("success", "Removed meal from health tracker.");
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not remove meal log"
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Vibrant Top Bar */}
      <header className="sticky top-0 z-30 border-b border-emerald-200/70 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 via-green-500 to-amber-500 text-2xl shadow-md shadow-emerald-500/20">
              <span className="animate-float-slow">🥗</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-zinc-900">
                  TrustChain Kitchen
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-emerald-100 to-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-900">
                  <Sparkles className="h-3 w-3 text-amber-600" />
                  Smart Fridge &amp; Restock
                </span>
              </div>
              <p className="text-xs font-medium text-zinc-500">
                Scan your fridge · Cook strictly with what you have · Restock missing staples
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Compact 3-Step Pill Indicator */}
            <div className="hidden lg:flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-xs font-bold text-zinc-700">
              <span className="text-emerald-700">1. Scan Fridge</span>
              <ArrowRight className="h-3 w-3 text-zinc-400" />
              <span className="text-orange-700">2. Strict Recipes</span>
              <ArrowRight className="h-3 w-3 text-zinc-400" />
              <span className="text-teal-700">3. Zepto / Blinkit</span>
            </div>

            <a
              href="#health-graph"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 transition-colors"
            >
              <Activity className="h-3.5 w-3.5 text-emerald-600" />
              <span>Health Graph</span>
            </a>

            <select
              aria-label="Household profile"
              value={householdId}
              onChange={(e) => setHouseholdId(e.target.value)}
              className="rounded-xl border border-emerald-200 bg-white px-3 py-1.5 text-xs font-bold text-zinc-700 outline-none focus:border-emerald-500"
            >
              <option value="default">Home Fridge</option>
              <option value="family-demo">Family Demo</option>
            </select>
          </div>
        </div>
      </header>

      {/* Main 3-Box Workflow */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-stretch">
          <Box1FridgeScan
            activeItems={activeItems}
            disabledNames={disabledNames}
            spoiledItems={spoiledItems}
            previewUrl={previewUrl}
            previewFileName={previewFileName}
            isScanning={isScanning}
            scanProvider={scanProvider}
            scanWarning={scanWarning}
            selectedModel={selectedModel}
            onSelectModel={setSelectedModel}
            onSelectAndScanFile={(file) => void scanFile(file)}
            onRunDemoScan={() => void handleRunDemoScan()}
            onRescanCurrent={() => void handleRescanCurrent()}
            onToggleItem={handleToggleItem}
            onRemoveItem={(name) => void handleRemoveItem(name)}
            onAddManualItem={(name) => void handleAddManualItem(name)}
          />

          <Box2StrictRecipes
            recipes={strictRecipes}
            activeIngredientCount={enabledItems.length}
            loading={loadingRecipes}
            onLogRecipe={handleLogRecipe}
          />

          <Box3WeeklyRestock
            staples={staples}
            activeFridgeNames={enabledItems.map((i) => i.name)}
            onAddStaple={handleAddStaple}
            onRemoveStaple={handleRemoveStaple}
            onNotify={showToast}
          />
        </div>

        <HealthGraphSection
          tracker={healthTracker}
          loading={loadingTracker}
          preset={healthPreset}
          startDate={healthStartDate}
          endDate={healthEndDate}
          activeFridgeNames={enabledItems.map((i) => i.name)}
          onSelectPreset={handleSelectHealthPreset}
          onCustomDateChange={handleCustomDateChange}
          onLogCustomMeal={handleLogCustomMeal}
          onDeleteLog={handleDeleteLog}
        />
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`animate-pop-in fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold shadow-xl ${
            toast.kind === "success"
              ? "bg-emerald-700 text-white"
              : "bg-rose-600 text-white"
          }`}
        >
          {toast.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <UtensilsCrossed className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
