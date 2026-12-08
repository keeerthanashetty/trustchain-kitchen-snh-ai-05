import type {
  AuditHistoryResponse,
  AuditTrace,
  Cart,
  GroceryItem,
  IdealComparisonResponse,
  KitchenInput,
  Order,
  PlatformComparisonResponse,
  RecipeRecommendation,
  ShoppingListResponse,
  SpoilageItem,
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
  health: () => requestJson<{ status: string }>("/api/health"),

  getInventory: (householdId: string) =>
    requestJson<{ household_id: string; inventory: GroceryItem[] }>(
      `/api/grocery/inventory/${encodeURIComponent(householdId)}`
    ),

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

  getAuditSample: () => requestJson<KitchenInput>("/api/audit/sample"),

  runAudit: (input: KitchenInput, useOllama = false, ollamaModel = "llama3.2") =>
    requestJson<{ trace: AuditTrace; ollama_error: string | null }>("/api/audit", {
      method: "POST",
      body: JSON.stringify({ input, use_ollama: useOllama, ollama_model: ollamaModel }),
    }),

  getAuditHistory: () => requestJson<AuditHistoryResponse>("/api/audit/history"),

  submitAuditFeedback: (traceId: string, approved: boolean, notes = "") =>
    requestJson<{ trace: AuditTrace; calibration: AuditHistoryResponse["calibration"] }>(
      `/api/audit/${encodeURIComponent(traceId)}/feedback`,
      {
        method: "POST",
        body: JSON.stringify({ approved, notes }),
      }
    ),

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

  getWeeklyShoppingList: (householdId: string) =>
    requestJson<ShoppingListResponse>(
      `/api/grocery/weekly-list/${encodeURIComponent(householdId)}/shopping`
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
};
