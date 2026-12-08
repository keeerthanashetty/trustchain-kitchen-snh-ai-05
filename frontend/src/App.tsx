import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AuditLogView } from "./components/AuditLogView";
import { FridgeSpoilageView } from "./components/FridgeSpoilageView";
import { IdealInventoryView } from "./components/IdealInventoryView";
import { PlatformCompareView } from "./components/PlatformCompareView";
import { RecipesAuditView } from "./components/RecipesAuditView";
import { SwiggyHero, type NavTabId } from "./components/SwiggyHero";
import { TutorialOverlay } from "./components/TutorialOverlay";
import type {
  AuditHistoryResponse,
  GroceryItem,
  IdealComparisonResponse,
  KitchenInput,
  PlatformComparisonResponse,
  RecipeRecommendation,
  SpoilageItem,
  VisionScanResponse,
} from "./types";

const TUTORIAL_STORAGE_KEY = "trustchain_tutorial_v1_done";

export default function App() {
  const [householdId, setHouseholdId] = useState("default");
  const [activeTab, setActiveTab] = useState<NavTabId>("fridge");
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [showTutorial, setShowTutorial] = useState<boolean>(() => {
    try {
      return !window.localStorage.getItem(TUTORIAL_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  const [spoilageItems, setSpoilageItems] = useState<SpoilageItem[]>([]);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [lastScanResult, setLastScanResult] = useState<VisionScanResponse | null>(null);

  const [recommendations, setRecommendations] = useState<RecipeRecommendation[]>([]);

  const [idealItems, setIdealItems] = useState<GroceryItem[]>([]);
  const [idealComparison, setIdealComparison] = useState<IdealComparisonResponse | null>(null);
  const [isGeneratingList, setIsGeneratingList] = useState(false);

  const [platformComparison, setPlatformComparison] = useState<PlatformComparisonResponse | null>(
    null
  );
  const [auditHistory, setAuditHistory] = useState<AuditHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [heroSearchQuery, setHeroSearchQuery] = useState("");
  const refreshSeqRef = useRef(0);

  const showToast = useCallback((kind: "success" | "error", text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 4500);
  }, []);

  const closeTutorial = () => {
    setShowTutorial(false);
    try {
      window.localStorage.setItem(TUTORIAL_STORAGE_KEY, "1");
    } catch {
      // ignore
    }
  };

  const refreshHouseholdData = useCallback(
    async (hid: string) => {
      const seq = ++refreshSeqRef.current;
      setLoading(true);
      try {
        const [spoilage, recs, ideal, comp, platforms, audits] = await Promise.all([
          api.getSpoilage(hid),
          api.getRecipeRecommendations(hid),
          api.getIdealInventory(hid),
          api.compareIdealInventory(hid),
          api.comparePlatforms(hid),
          api.getAuditHistory(),
        ]);
        if (seq !== refreshSeqRef.current) return;
        setSpoilageItems(spoilage.items);
        setRecommendations(recs.recommendations);
        setIdealItems(ideal.items);
        setIdealComparison(comp);
        setPlatformComparison(platforms);
        setAuditHistory(audits);
      } catch (err) {
        if (seq !== refreshSeqRef.current) return;
        showToast("error", err instanceof Error ? err.message : "Failed to load dashboard data");
      } finally {
        if (seq === refreshSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    void refreshHouseholdData(householdId);
  }, [householdId, refreshHouseholdData]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [activeTab]);

  const handleScanImage = async (file: File, provider: string) => {
    setIsScanningImage(true);
    try {
      const result = await api.scanFridgeImage(householdId, file, false, provider);
      setLastScanResult(result);
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        `Detected & added ${result.usable_items.length} item(s) from your fridge photo.`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Image scan failed");
    } finally {
      setIsScanningImage(false);
    }
  };

  const handleAddIdealItem = async (item: GroceryItem) => {
    try {
      await api.addIdealInventoryItem(householdId, item);
      await refreshHouseholdData(householdId);
      showToast("success", `Added ${item.name} to Weekly Plan.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not add staple");
    }
  };

  const handleRemoveIdealItem = async (name: string, unit: string) => {
    try {
      await api.removeIdealInventoryItem(householdId, name, unit);
      await refreshHouseholdData(householdId);
      showToast("success", `Removed ${name} from Weekly Plan.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not remove staple");
    }
  };

  const handleGenerateShoppingList = async () => {
    setIsGeneratingList(true);
    try {
      const list = await api.generateShoppingList(householdId);
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        `Shopping list ready with ${list.items.length} item(s).`
      );
      setActiveTab("compare");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to generate list");
    } finally {
      setIsGeneratingList(false);
    }
  };

  const handleSendMissingToWeeklyList = async (items: GroceryItem[], sourceLabel: string) => {
    try {
      const result = await api.reconcileWeeklyShoppingList(householdId, items, sourceLabel);
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        `Updated weekly shopping list (${result.items.length} total items).`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not update weekly list");
    }
  };

  const handleRemoveWeeklyListItem = async (itemName: string, unit: string) => {
    try {
      await api.removeWeeklyListItem(householdId, itemName, unit);
      await refreshHouseholdData(householdId);
      showToast("success", `Removed ${itemName} from shopping list.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not remove item");
    }
  };

  const handleRecordAuditTrace = async (input: KitchenInput) => {
    try {
      const trace = await api.runAudit(input);
      const audits = await api.getAuditHistory();
      setAuditHistory(audits);
      showToast(
        "success",
        `Saved audit trace (${trace.decision.toUpperCase()} · Risk ${trace.risk_score}/100).`
      );
      setActiveTab("audit");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not record audit trace");
    }
  };

  const handleSubmitAuditFeedback = async (
    traceId: string,
    approved: boolean,
    notes: string
  ) => {
    try {
      await api.submitAuditFeedback(traceId, approved, notes);
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        approved
          ? "Feedback recorded — calibrated confidence updated."
          : "Issue flagged — calibrated confidence updated."
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not submit feedback");
    }
  };

  const handleHeroSearch = (query: string) => {
    const q = query.trim().toLowerCase();
    setHeroSearchQuery(query.trim());
    if (!q) {
      setActiveTab("fridge");
      return;
    }
    const inFridge = spoilageItems.some((item) => item.name.toLowerCase().includes(q));
    const inRecipes = recommendations.some((rec) => rec.name.toLowerCase().includes(q));
    if (inFridge) {
      setActiveTab("fridge");
    } else if (inRecipes) {
      setActiveTab("recipes");
    } else {
      setActiveTab("compare");
    }
    document.getElementById("workspace-main")?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSelectTab = (tab: NavTabId) => {
    setActiveTab(tab);
    document.getElementById("workspace-main")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-[#FBF8F9] text-[#1A1416]">
      <TutorialOverlay isOpen={showTutorial} onClose={closeTutorial} />

      <SwiggyHero
        activeTab={activeTab}
        householdId={householdId}
        freshCount={spoilageItems.length}
        recipeCount={recommendations.length}
        compareItemCount={platformComparison?.item_count ?? 0}
        auditCount={auditHistory?.traces.length ?? 0}
        onSelectTab={handleSelectTab}
        onChangeHousehold={setHouseholdId}
        onOpenGuide={() => setShowTutorial(true)}
        onQuickSearch={handleHeroSearch}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <div
            className={`rounded-2xl px-5 py-3 text-xs font-extrabold text-white shadow-xl ${
              toast.kind === "success" ? "bg-[#4A0B1B]" : "bg-[#DC2626]"
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main id="workspace-main" className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        {activeTab === "fridge" && (
          <FridgeSpoilageView
            items={spoilageItems}
            loading={loading}
            isScanning={isScanningImage}
            lastScanResult={lastScanResult}
            externalSearchQuery={heroSearchQuery}
            onScanImage={handleScanImage}
            onAddToIdeal={handleAddIdealItem}
            onGoToRecipes={() => setActiveTab("recipes")}
          />
        )}
        {activeTab === "recipes" && (
          <RecipesAuditView
            recommendations={recommendations}
            onSendMissingToWeeklyList={handleSendMissingToWeeklyList}
            onRecordAuditTrace={handleRecordAuditTrace}
          />
        )}
        {activeTab === "ideal" && (
          <IdealInventoryView
            idealItems={idealItems}
            comparison={idealComparison}
            onAddItem={handleAddIdealItem}
            onRemoveItem={handleRemoveIdealItem}
            onGenerateShoppingList={handleGenerateShoppingList}
            isGenerating={isGeneratingList}
          />
        )}
        {activeTab === "compare" && (
          <PlatformCompareView
            comparison={platformComparison}
            loading={loading}
            onRemoveListItem={handleRemoveWeeklyListItem}
            onGoToIdeal={() => setActiveTab("ideal")}
          />
        )}
        {activeTab === "audit" && (
          <AuditLogView
            history={auditHistory}
            loading={loading}
            onSubmitFeedback={handleSubmitAuditFeedback}
          />
        )}
      </main>
    </div>
  );
}
