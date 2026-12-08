export interface GroceryItem {
  name: string;
  quantity?: string | null;
  unit?: string | null;
  healthy_swap?: string | null;
  category?: string | null;
}

export interface SpoilageItem extends GroceryItem {
  days_remaining: number;
  urgency: "spoiled" | "urgent" | "soon" | "fresh";
  is_perishable_produce?: boolean;
  storage_tip: string;
  freshness_status?: "fresh" | "use_soon" | "rotten";
  spoilage_cues?: string[];
  essential?: boolean;
}

export interface VisionDetectedItem extends GroceryItem {
  category: "fruits" | "vegetables" | "dairy" | "proteins" | "staples";
  freshness_status: "fresh" | "use_soon" | "rotten";
  spoilage_cues: string[];
  days_remaining: number;
  essential: boolean;
}

export interface VisionScanResponse {
  household_id: string;
  provider_used: string;
  provider_warning: string | null;
  detected_items: VisionDetectedItem[];
  usable_items: VisionDetectedItem[];
  spoiled_items: VisionDetectedItem[];
  replacement_shopping_list: ShoppingListResponse | null;
}

export interface Nutrition {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface Recipe {
  name: string;
  description: string;
  servings: number;
  ingredients: GroceryItem[];
  nutrition_per_serving: Nutrition;
}

export interface MacroTargets {
  calories_max?: number | null;
  protein_g_min?: number | null;
  carbs_g_max?: number | null;
  fat_g_max?: number | null;
}

export interface KitchenInput {
  schema_version: string;
  detected_ingredients: GroceryItem[];
  proposed_recipe: Recipe;
  macro_targets?: MacroTargets;
}

export interface AuditEvidence {
  check: string;
  result: string;
  detail: string;
  item?: string;
}

export interface MacroViolation {
  nutrient: string;
  rule: string;
  actual: number;
  limit: number;
}

export interface AuditFeedback {
  approved: boolean;
  notes: string;
  updated_at: string;
}

export interface OllamaReview {
  summary: string;
  findings: Array<{
    severity?: string;
    finding?: string;
    evidence?: string;
  }>;
}

export interface AuditTrace {
  trace_id: string;
  created_at: string;
  recipe_name: string;
  decision: "approve" | "review" | "reject";
  risk_score: number;
  confidence: number;
  calibrated_confidence: number;
  calibration_feedback_count: number;
  missing_items: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  macro_violations: MacroViolation[];
  evidence: AuditEvidence[];
  input_snapshot: KitchenInput | null;
  llm_review: OllamaReview | null;
  feedback: AuditFeedback | null;
}

export interface AuditHistoryResponse {
  version?: number;
  traces: AuditTrace[];
  feedback: Record<string, AuditFeedback>;
  calibration: {
    feedback_count: number;
    approval_rate: number | null;
    calibrated_confidence: number | null;
    last_updated?: string | null;
  };
}

export interface RecipeIngredientDetail extends GroceryItem {
  in_fridge: boolean;
}

export interface RecipeRecommendation {
  id: string;
  name: string;
  description: string;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  instructions: string[];
  ingredients: RecipeIngredientDetail[];
  matched_count: number;
  total_ingredients: number;
  match_percent: number;
  perishable_used: string[];
  available_ingredients: GroceryItem[];
  missing_ingredients: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  nutrition_per_serving: Nutrition;
  audit_summary: {
    decision: "approve" | "review" | "reject";
    risk_score: number;
    confidence: number;
    calibrated_confidence: number;
    macro_violations: MacroViolation[];
  };
  kitchen_input: KitchenInput;
}

export interface IdealComparisonResponse {
  household_id: string;
  inventory: GroceryItem[];
  ideal_inventory: GroceryItem[];
  missing_items: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  macro_violations: MacroViolation[];
  decision: string;
  risk_score: number;
  audit: AuditTrace;
}

export interface ShoppingListResponse {
  shopping_list_id?: string;
  household_id: string;
  created_at?: string;
  shopping_list?: null;
  items: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  decision?: string;
  risk_score?: number;
  audit?: AuditTrace;
}

export interface PlatformQuotedItem extends GroceryItem {
  pack_count: number;
  price: number;
  in_stock: boolean;
}

export interface PlatformQuote {
  platform_id: "blinkit" | "zepto" | "instamart" | string;
  name: string;
  eta_minutes: number;
  tagline: string;
  total_packs: number;
  delivery_fee: number;
  handling_fee: number;
  coupon_code: string | null;
  coupon_discount: number;
  subtotal: number;
  total: number;
  is_best_value: boolean;
  items: PlatformQuotedItem[];
}

export interface PlatformComparisonResponse {
  household_id: string;
  shopping_list_id: string | null;
  item_count: number;
  platforms: PlatformQuote[];
}

export interface Cart {
  cart_id: string;
  household_id: string;
  platform?: string | null;
  created_at: string;
  items: GroceryItem[];
  status: "pending" | "approved" | "rejected" | "blocked";
  decision: "approve" | "review" | "reject";
  cart_decision?: string;
  decision_notes?: string;
  decided_at?: string;
  risk_score: number;
  missing_items: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  audit: AuditTrace;
}

export interface Order {
  order_id: string;
  household_id: string;
  cart_id: string;
  platform?: string | null;
  created_at: string;
  items: GroceryItem[];
  decision: string;
  risk_score: number;
  missing_items: GroceryItem[];
  healthy_swaps: Array<{ item: string; swap: string }>;
  audit: AuditTrace;
}
