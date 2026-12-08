import { useCallback, useEffect, useRef, useState } from "react";
import { HelpCircle, MapPin, ShieldCheck, ShoppingBag } from "lucide-react";
import { api } from "./api";
import { CartView } from "./components/CartView";
import { FridgeSpoilageView } from "./components/FridgeSpoilageView";
import { IdealInventoryView } from "./components/IdealInventoryView";
import { OrdersView } from "./components/OrdersView";
import { PlatformCompareView } from "./components/PlatformCompareView";
import { RecipesAuditView } from "./components/RecipesAuditView";
import { TutorialOverlay } from "./components/TutorialOverlay";
import type {
  Cart,
  GroceryItem,
  IdealComparisonResponse,
  KitchenInput,
  Order,
  PlatformComparisonResponse,
  PlatformQuote,
  RecipeRecommendation,
  SpoilageItem,
  VisionScanResponse,
} from "./types";

type TabId = "fridge" | "recipes" | "ideal" | "compare" | "cart" | "orders";

const CART_STORAGE_PREFIX = "trustchain_active_cart_";
const TUTORIAL_STORAGE_KEY = "trustchain_tutorial_v1_done";

function getStoredCartId(householdId: string): string | null {
  try {
    return window.localStorage.getItem(`${CART_STORAGE_PREFIX}${householdId}`);
  } catch {
    return null;
  }
}

function setStoredCartId(householdId: string, cartId: string | null): void {
  try {
    const key = `${CART_STORAGE_PREFIX}${householdId}`;
    if (cartId) {
      window.localStorage.setItem(key, cartId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const [householdId, setHouseholdId] = useState("default");
  const [activeTab, setActiveTab] = useState<TabId>("fridge");
  const [toast, setToast] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [showTutorial, setShowTutorial] = useState<boolean>(() => {
    try {
      return !window.localStorage.getItem(TUTORIAL_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  const [spoilageItems, setSpoilageItems] = useState<SpoilageItem[]>([]);
  const [spoiledItems, setSpoiledItems] = useState<SpoilageItem[]>([]);
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [lastScanResult, setLastScanResult] = useState<VisionScanResponse | null>(null);

  const [recommendations, setRecommendations] = useState<RecipeRecommendation[]>([]);

  const [idealItems, setIdealItems] = useState<GroceryItem[]>([]);
  const [idealComparison, setIdealComparison] = useState<IdealComparisonResponse | null>(null);
  const [isGeneratingList, setIsGeneratingList] = useState(false);

  const [platformComparison, setPlatformComparison] = useState<PlatformComparisonResponse | null>(
    null
  );
  const [submittingPlatform, setSubmittingPlatform] = useState<string | null>(null);
  const submittingPlatformRef = useRef(false);

  const [activeCart, setActiveCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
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

  const syncPersistedCart = useCallback(async (hid: string) => {
    const storedId = getStoredCartId(hid);
    if (!storedId) {
      setActiveCart(null);
      return;
    }
    try {
      const cart = await api.getCart(storedId);
      if (cart.status === "pending") {
        setActiveCart(cart);
      } else {
        setStoredCartId(hid, null);
        setActiveCart(null);
      }
    } catch {
      setStoredCartId(hid, null);
      setActiveCart(null);
    }
  }, []);

  const refreshHouseholdData = useCallback(
    async (hid: string) => {
      const seq = ++refreshSeqRef.current;
      setLoading(true);
      try {
        const [spoilage, recs, ideal, comp, platforms, ordersRes] = await Promise.all([
          api.getSpoilage(hid),
          api.getRecipeRecommendations(hid),
          api.getIdealInventory(hid),
          api.compareIdealInventory(hid),
          api.comparePlatforms(hid),
          api.getOrders(hid),
        ]);
        if (seq !== refreshSeqRef.current) return;
        setSpoilageItems(spoilage.items);
        setSpoiledItems(spoilage.spoiled_items ?? []);
        setRecommendations(recs.recommendations);
        setIdealItems(ideal.items);
        setIdealComparison(comp);
        setPlatformComparison(platforms);
        setOrders(ordersRes.orders);
        await syncPersistedCart(hid);
      } catch (err) {
        if (seq !== refreshSeqRef.current) return;
        showToast("error", err instanceof Error ? err.message : "Failed to load dashboard data");
      } finally {
        if (seq === refreshSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [showToast, syncPersistedCart]
  );

  useEffect(() => {
    void refreshHouseholdData(householdId);
  }, [householdId, refreshHouseholdData]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [activeTab]);

  const handleScanImage = async (
    file: File,
    autoReconcileSpoiled: boolean,
    provider: string
  ) => {
    setIsScanningImage(true);
    try {
      const result = await api.scanFridgeImage(
        householdId,
        file,
        autoReconcileSpoiled,
        provider
      );
      setLastScanResult(result);
      await refreshHouseholdData(householdId);
      const addedNotice =
        autoReconcileSpoiled && result.spoiled_items.length > 0
          ? " Rotten items added to shopping list."
          : "";
      showToast(
        "success",
        `Synced ${result.usable_items.length} fresh and ${result.spoiled_items.length} spoiled item(s).${addedNotice}`
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Fridge image scan failed");
    } finally {
      setIsScanningImage(false);
    }
  };

  const handleAddIdealItem = async (item: GroceryItem) => {
    try {
      const res = await api.addIdealInventoryItem(householdId, item);
      setIdealItems(res.items);
      const [comp, platforms] = await Promise.all([
        api.compareIdealInventory(householdId),
        api.comparePlatforms(householdId),
      ]);
      setIdealComparison(comp);
      setPlatformComparison(platforms);
      showToast("success", `Added "${item.name}" to weekly plan.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to add item");
    }
  };

  const handleRemoveIdealItem = async (name: string, unit: string) => {
    try {
      const res = await api.removeIdealInventoryItem(householdId, name, unit);
      setIdealItems(res.items);
      const [comp, platforms] = await Promise.all([
        api.compareIdealInventory(householdId),
        api.comparePlatforms(householdId),
      ]);
      setIdealComparison(comp);
      setPlatformComparison(platforms);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Failed to remove item");
    }
  };

  const handleGenerateShoppingList = async () => {
    setIsGeneratingList(true);
    try {
      await api.generateShoppingList(householdId);
      const platforms = await api.comparePlatforms(householdId);
      setPlatformComparison(platforms);
      setActiveTab("compare");
      showToast("success", "Shopping list updated across platforms.");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not generate shopping list");
    } finally {
      setIsGeneratingList(false);
    }
  };

  const handleSelectPlatform = async (quote: PlatformQuote) => {
    if (submittingPlatformRef.current) return;
    submittingPlatformRef.current = true;
    setSubmittingPlatform(quote.platform_id);
    try {
      const cart = await api.createCart({
        household_id: householdId,
        platform: quote.name,
        shopping_list_id: platformComparison?.shopping_list_id ?? undefined,
        items: platformComparison?.shopping_list_id ? undefined : quote.items,
      });
      setStoredCartId(householdId, cart.cart_id);
      setActiveCart(cart);
      setActiveTab("cart");
      showToast("success", `Staged cart on ${quote.name}.`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not create cart");
    } finally {
      submittingPlatformRef.current = false;
      setSubmittingPlatform(null);
    }
  };

  const handleCreateCartFromRecipe = async (recipeInput: KitchenInput) => {
    if (submittingPlatformRef.current) return;
    submittingPlatformRef.current = true;
    setSubmittingPlatform("recipe");
    try {
      const cart = await api.createCart({
        household_id: householdId,
        platform: "Recipe Order",
        recipe_input: recipeInput,
      });
      setStoredCartId(householdId, cart.cart_id);
      setActiveCart(cart);
      setActiveTab("cart");
      showToast("success", `Staged cart for ${recipeInput.proposed_recipe.name}`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not create cart from recipe");
    } finally {
      submittingPlatformRef.current = false;
      setSubmittingPlatform(null);
    }
  };

  const handleSendMissingToWeeklyList = async (items: GroceryItem[], sourceLabel: string) => {
    try {
      const reconciled = await api.reconcileWeeklyShoppingList(householdId, items, sourceLabel);
      const platforms = await api.comparePlatforms(householdId);
      setPlatformComparison(platforms);
      setActiveTab("compare");
      showToast(
        "success",
        `Added ${reconciled.items.length} unique item(s) to your shopping list.`
      );
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not reconcile weekly shopping list"
      );
    }
  };

  const handleRemoveWeeklyListItem = async (itemName: string, unit: string) => {
    try {
      await api.removeWeeklyListItem(householdId, itemName, unit);
      const platforms = await api.comparePlatforms(householdId);
      setPlatformComparison(platforms);
      showToast("success", `Removed "${itemName}" from shopping list.`);
    } catch (err) {
      showToast(
        "error",
        err instanceof Error ? err.message : "Could not remove item from shopping list"
      );
    }
  };

  const handleDecideCart = async (cartId: string, approved: boolean, notes: string) => {
    try {
      const updated = await api.decideCart(cartId, approved, notes);
      setActiveCart(updated);
      if (updated.status !== "pending") {
        setStoredCartId(householdId, null);
      }
      const ordersRes = await api.getOrders(householdId);
      setOrders(ordersRes.orders);
      showToast(
        updated.status === "blocked" ? "error" : "success",
        updated.status === "approved"
          ? "Order approved and recorded."
          : updated.status === "blocked"
            ? "Approval blocked by TrustChain REJECT policy."
            : "Cart rejected."
      );
      if (updated.status === "approved") {
        setActiveCart(null);
        setActiveTab("orders");
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not submit cart decision");
    }
  };

  const cartBadgeCount = activeCart && activeCart.status === "pending" ? activeCart.items.length : 0;

  const navTabs: Array<{ id: TabId; label: string; badge?: number }> = [
    { id: "fridge", label: "Fridge", badge: spoiledItems.length || undefined },
    { id: "recipes", label: "Recipes" },
    { id: "ideal", label: "Weekly Plan" },
    { id: "compare", label: "Compare", badge: platformComparison?.item_count || undefined },
    { id: "orders", label: "Orders", badge: orders.length || undefined },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#1C1E21]">
      <TutorialOverlay isOpen={showTutorial} onClose={closeTutorial} />

      {/* Clean White Top Bar with Single Main Color (#0B7A5C) Accent */}
      <header className="sticky top-0 z-30 border-b border-[#E6E8EC] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <button
            type="button"
            onClick={() => setActiveTab("fridge")}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B7A5C] text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-base font-extrabold leading-none tracking-tight text-[#1C1E21]">
                TrustChain Kitchen
              </span>
              <span className="text-[11px] font-medium text-[#686B78]">
                Pantry &amp; Smart Grocery
              </span>
            </div>
          </button>

          <nav className="order-3 flex w-full items-center gap-1 overflow-x-auto border-t border-[#F2F3F5] pt-2.5 md:order-2 md:w-auto md:border-t-0 md:pt-0">
            {navTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  data-tour-tab={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    active
                      ? "bg-[#0B7A5C] text-white"
                      : "text-[#4A4E5A] hover:bg-[#F4F5F7] hover:text-[#1C1E21]"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold tabular-nums ${
                        active
                          ? "bg-white/20 text-white"
                          : tab.id === "fridge"
                            ? "bg-[#FEE2E2] text-[#DC2626]"
                            : "bg-[#EBF7F3] text-[#0B7A5C]"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="order-2 flex items-center gap-2.5 md:order-3">
            <button
              type="button"
              onClick={() => setShowTutorial(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E6E8EC] bg-white px-2.5 py-2 text-xs font-semibold text-[#4A4E5A] hover:bg-[#F4F5F7] cursor-pointer"
              title="Open walkthrough guide"
            >
              <HelpCircle className="h-3.5 w-3.5 text-[#0B7A5C]" />
              <span className="hidden sm:inline">Guide</span>
            </button>

            <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-[#E6E8EC] bg-[#F7F8FA] px-3 py-2 text-xs font-bold text-[#1C1E21]">
              <MapPin className="h-3.5 w-3.5 text-[#0B7A5C]" />
              <select
                aria-label="Select household"
                value={householdId}
                onChange={(e) => setHouseholdId(e.target.value)}
                className="bg-transparent font-bold text-[#1C1E21] focus:outline-none cursor-pointer"
              >
                <option value="default">default</option>
                <option value="family-demo">family-demo</option>
              </select>
            </div>

            <button
              data-tour-tab="cart"
              type="button"
              onClick={() => setActiveTab("cart")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition cursor-pointer ${
                activeTab === "cart"
                  ? "bg-[#0B7A5C] text-white"
                  : "bg-[#111111] text-white hover:bg-[#262626]"
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>My Cart</span>
              {cartBadgeCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0B7A5C] px-1 text-[10px] font-extrabold tabular-nums text-white ring-1 ring-white/30">
                  {cartBadgeCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <div
            className={`rounded-2xl px-5 py-3 text-xs font-extrabold text-white shadow-xl ${
              toast.kind === "success" ? "bg-[#111111]" : "bg-[#DC2626]"
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        {activeTab === "fridge" && (
          <FridgeSpoilageView
            items={spoilageItems}
            spoiledItems={spoiledItems}
            loading={loading}
            isScanning={isScanningImage}
            lastScanResult={lastScanResult}
            onScanImage={handleScanImage}
            onAddToIdeal={handleAddIdealItem}
            onReconcileSpoiled={handleSendMissingToWeeklyList}
            onGoToRecipes={() => setActiveTab("recipes")}
            onGoToCompare={() => setActiveTab("compare")}
          />
        )}
        {activeTab === "recipes" && (
          <RecipesAuditView
            recommendations={recommendations}
            onCreateCartFromRecipe={handleCreateCartFromRecipe}
            onSendMissingToWeeklyList={handleSendMissingToWeeklyList}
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
            submittingPlatform={submittingPlatform}
            onSelectPlatform={handleSelectPlatform}
            onRemoveListItem={handleRemoveWeeklyListItem}
            onGoToIdeal={() => setActiveTab("ideal")}
          />
        )}
        {activeTab === "cart" && (
          <CartView
            cart={activeCart}
            loading={loading}
            onDecideCart={handleDecideCart}
            onGoToCompare={() => setActiveTab("compare")}
          />
        )}
        {activeTab === "orders" && <OrdersView orders={orders} loading={loading} />}
      </main>
    </div>
  );
}
