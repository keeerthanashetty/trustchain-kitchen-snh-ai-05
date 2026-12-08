import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { AuditLogView } from "./components/AuditLogView";
import { FridgeSpoilageView } from "./components/FridgeSpoilageView";
import { PlatformCompareView } from "./components/PlatformCompareView";
import { RecipesAuditView } from "./components/RecipesAuditView";
import { SwiggyHero, type NavTabId } from "./components/SwiggyHero";
import { TutorialOverlay } from "./components/TutorialOverlay";
import type {
  AuditHistoryResponse,
  GroceryItem,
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

  const [platformComparison, setPlatformComparison] = useState<PlatformComparisonResponse | null>(
    null
  );
  const [missingSearchQueue, setMissingSearchQueue] = useState<string[]>([]);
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
        const [spoilage, recs, platforms, audits] = await Promise.all([
          api.getSpoilage(hid),
          api.getRecipeRecommendations(hid),
          api.comparePlatforms(hid),
          api.getAuditHistory(),
        ]);
        if (seq !== refreshSeqRef.current) return;
        setSpoilageItems(spoilage.items);
        setRecommendations(recs.recommendations);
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

  const handleSendMissingToWeeklyList = async (items: GroceryItem[], sourceLabel: string) => {
    try {
      const result = await api.reconcileWeeklyShoppingList(householdId, items, sourceLabel);
      setMissingSearchQueue(items.map((item) => item.name));
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        `Queued ${items.length} missing item(s) in Compare (${result.items.length} total).`
      );
      setActiveTab("compare");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not queue missing items");
    }
  };

  const handleRemoveWeeklyListItem = async (itemName: string, unit: string) => {
    try {
      await api.removeWeeklyListItem(householdId, itemName, unit);
      setMissingSearchQueue((prev) =>
        prev.filter((name) => name.toLowerCase() !== itemName.toLowerCase())
      );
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

  const handleSubmitAuditItemFeedback = async (
    traceId: string,
    itemIndex: number,
    accurate: boolean
  ) => {
    try {
      await api.submitAuditItemFeedback(traceId, itemIndex, accurate);
      await refreshHouseholdData(householdId);
      showToast(
        "success",
        accurate
          ? "Item marked Accurate — calibrated confidence updated."
          : "Item marked Not Accurate — calibrated confidence updated."
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not submit item feedback");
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
      setMissingSearchQueue([query.trim()]);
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
        {activeTab === "compare" && (
          <PlatformCompareView
            comparison={platformComparison}
            loading={loading}
            searchQueue={missingSearchQueue}
            onRemoveListItem={handleRemoveWeeklyListItem}
            onGoToRecipes={() => setActiveTab("recipes")}
          />
        )}
        {activeTab === "audit" && (
          <AuditLogView
            history={auditHistory}
            loading={loading}
            onSubmitFeedback={handleSubmitAuditFeedback}
            onSubmitItemFeedback={handleSubmitAuditItemFeedback}
          />
        )}
      </main>
    </div>
  );
}
