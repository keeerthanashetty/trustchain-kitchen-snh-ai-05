import type {
  Cart,
  GroceryItem,
  HealthTrackerResponse,
  IdealComparisonResponse,
  KitchenInput,
  LoggedMeal,
  MealHealthEvaluation,
  Nutrition,
  Order,
  PlatformComparisonResponse,
  RecipeRecommendation,
  ShoppingListResponse,
  SpoilageItem,
  StrictRecipeResponse,
  VisionScanResponse,
} from "./types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === "string") {
        detail = errBody.detail;
      } else if (errBody?.detail) {
        detail = JSON.stringify(errBody.detail);
      }
    } catch {
      // keep fallback message
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export const api = {
  getSpoilage: (householdId: string) =>
    requestJson<{
      household_id: string;
      items: SpoilageItem[];
      spoiled_items: SpoilageItem[];
    }>(`/api/grocery/spoilage/${encodeURIComponent(householdId)}`),

  scanFridgeImage: async (
    householdId: string,
    file: File,
    autoReconcileSpoiled = false,
    provider?: string
  ): Promise<VisionScanResponse> => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("auto_reconcile_spoiled", String(autoReconcileSpoiled));
    if (provider) {
      formData.append("provider", provider);
    }
    const response = await fetch(
      `/api/grocery/inventory/${encodeURIComponent(householdId)}/scan-image`,
      {
        method: "POST",
        body: formData,
      }
    );
    if (!response.ok) {
      let detail = `Image scan failed (${response.status})`;
      try {
        const err = await response.json();
        if (typeof err?.detail === "string") detail = err.detail;
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    return response.json() as Promise<VisionScanResponse>;
  },

  getRecipeRecommendations: (householdId: string) =>
    requestJson<{ household_id: string; recommendations: RecipeRecommendation[] }>(
      `/api/recipes/recommendations/${encodeURIComponent(householdId)}`
    ),

  updateInventory: (householdId: string, items: GroceryItem[]) =>
    requestJson<{ household_id: string; inventory: GroceryItem[] }>(
      `/api/grocery/inventory/${encodeURIComponent(householdId)}`,
      {
        method: "PUT",
        body: JSON.stringify({ items }),
      }
    ),

  getStrictRecipes: (householdId: string, ingredients: GroceryItem[]) =>
    requestJson<StrictRecipeResponse>("/api/recipes/strict", {
      method: "POST",
      body: JSON.stringify({
        household_id: householdId,
        ingredients,
      }),
    }),

  getIdealInventory: (householdId: string) =>
    requestJson<{ household_id: string; items: GroceryItem[] }>(
      `/api/grocery/ideal-inventory/${encodeURIComponent(householdId)}`
    ),

  addIdealInventoryItem: (householdId: string, item: GroceryItem) =>
    requestJson<{ household_id: string; items: GroceryItem[] }>("/api/grocery/ideal-inventory", {
      method: "POST",
      body: JSON.stringify({
        household_id: householdId,
        name: item.name,
        quantity: item.quantity ?? undefined,
        unit: item.unit ?? undefined,
        healthy_swap: item.healthy_swap ?? undefined,
        category: item.category ?? undefined,
      }),
    }),

  removeIdealInventoryItem: (householdId: string, itemName: string, unit = "") =>
    requestJson<{ household_id: string; items: GroceryItem[] }>(
      `/api/grocery/ideal-inventory/${encodeURIComponent(householdId)}?item_name=${encodeURIComponent(
        itemName
      )}&unit=${encodeURIComponent(unit)}`,
      { method: "DELETE" }
    ),

  compareIdealInventory: (householdId: string) =>
    requestJson<IdealComparisonResponse>(
      `/api/grocery/ideal-inventory/${encodeURIComponent(householdId)}/comparison`
    ),

  generateShoppingList: (householdId: string) =>
    requestJson<ShoppingListResponse>(
      `/api/grocery/ideal-inventory/${encodeURIComponent(householdId)}/generate-shopping-list`,
      { method: "POST" }
    ),

  reconcileWeeklyShoppingList: (
    householdId: string,
    items: GroceryItem[],
    sourceLabel = "recipe"
  ) =>
    requestJson<ShoppingListResponse>(
      `/api/grocery/weekly-list/${encodeURIComponent(householdId)}/reconcile`,
      {
        method: "POST",
        body: JSON.stringify({ items, source_label: sourceLabel }),
      }
    ),

  removeWeeklyListItem: (householdId: string, itemName: string, unit = "") =>
    requestJson<ShoppingListResponse>(
      `/api/grocery/weekly-list/${encodeURIComponent(householdId)}/items?item_name=${encodeURIComponent(
        itemName
      )}&unit=${encodeURIComponent(unit)}`,
      { method: "DELETE" }
    ),

  comparePlatforms: (householdId: string) =>
    requestJson<PlatformComparisonResponse>(
      `/api/grocery/platforms/compare/${encodeURIComponent(householdId)}`
    ),

  createCart: (payload: {
    household_id: string;
    items?: GroceryItem[];
    shopping_list_id?: string | null;
    recipe_input?: KitchenInput;
    platform?: string;
  }) =>
    requestJson<Cart>("/api/grocery/cart", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getCart: (cartId: string) =>
    requestJson<Cart>(`/api/grocery/cart/${encodeURIComponent(cartId)}`),

  decideCart: (cartId: string, approved: boolean, notes = "") =>
    requestJson<Cart>(`/api/grocery/cart/${encodeURIComponent(cartId)}/decision`, {
      method: "POST",
      body: JSON.stringify({ approved, notes }),
    }),

  getOrders: (householdId: string) =>
    requestJson<{ household_id: string; orders: Order[] }>(
      `/api/grocery/orders/${encodeURIComponent(householdId)}`
    ),

  getHealthTracker: (householdId: string, startDate?: string, endDate?: string) => {
    const params = new URLSearchParams();
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    return requestJson<HealthTrackerResponse>(
      `/api/health-tracker/${encodeURIComponent(householdId)}${qs ? `?${qs}` : ""}`
    );
  },

  logMeal: (
    householdId: string,
    payload: {
      meal_name: string;
      ingredients?: string[];
      nutrition?: Nutrition | null;
      date?: string;
      source?: "recipe" | "custom" | "fridge";
    }
  ) =>
    requestJson<{
      entry: LoggedMeal;
      health_evaluation: MealHealthEvaluation;
      tracker: HealthTrackerResponse;
    }>(`/api/health-tracker/${encodeURIComponent(householdId)}/log`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteMealLog: (householdId: string, logId: string) =>
    requestJson<{ household_id: string; deleted: boolean }>(
      `/api/health-tracker/${encodeURIComponent(householdId)}/log/${encodeURIComponent(logId)}`,
      { method: "DELETE" }
    ),
};
