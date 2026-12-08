import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Clock, Flame, ListPlus, ShieldCheck, Users } from "lucide-react";
import type { GroceryItem, KitchenInput, RecipeRecommendation } from "../types";
import { DecisionBadge } from "./DecisionBadge";

interface Props {
  recommendations: RecipeRecommendation[];
  onSendMissingToWeeklyList: (items: GroceryItem[], sourceLabel: string) => Promise<void>;
  onRecordAuditTrace?: (input: KitchenInput) => Promise<void>;
}

export function RecipesAuditView({
  recommendations,
  onSendMissingToWeeklyList,
  onRecordAuditTrace,
}: Props) {
  const [sentRecipeId, setSentRecipeId] = useState<string | null>(null);
  const [openStepsId, setOpenStepsId] = useState<string | null>(
    recommendations[0]?.id ?? null
  );

  const handleSendMissing = async (rec: RecipeRecommendation) => {
    setSentRecipeId(rec.id);
    await onSendMissingToWeeklyList(rec.missing_ingredients, rec.name);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">
            Recipes From Your Fridge
          </h2>
                  <p className="mt-1 text-sm font-medium text-[#686B78]">
            Prioritized around your fridge ingredients, with exact quantities and cooking steps.
          </p>
        </div>
      </div>

      {recommendations.length === 0 ? (
        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-12 text-center text-sm font-medium text-[#686B78] shadow-xs">
          Your fridge is empty — upload a fridge photo on the Fridge tab to curate AI recipes from your ingredients.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {recommendations.map((rec, idx) => {
            const isSent = sentRecipeId === rec.id;
            const stepsOpen = openStepsId === rec.id || (openStepsId === null && idx === 0);

            return (
              <article
                key={rec.id}
                className="flex flex-col justify-between overflow-hidden rounded-3xl border border-[#E6E8EC] bg-white p-6 shadow-[0_2px_16px_rgba(0,0,0,0.03)]"
              >
                <div className="space-y-5">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#FFF1F2] px-2.5 py-0.5 text-[11px] font-bold text-[#7A162E] tabular-nums">
                          {rec.match_percent}% in fridge
                        </span>
                        <DecisionBadge decision={rec.audit_summary.decision} />
                        <span className="rounded-full bg-[#F7F8FA] border border-[#E6E8EC] px-2.5 py-0.5 text-[10px] font-bold text-[#4A4E5A] tabular-nums">
                          Risk {rec.audit_summary.risk_score}/100 · Conf {Math.round(rec.audit_summary.calibrated_confidence * 100)}%
                        </span>
                      </div>
                      <h3 className="text-xl font-extrabold tracking-tight text-[#1C1E21]">
                        {rec.name}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#686B78]">{rec.description}</p>
                    </div>
                    <img
                      src="/images/meal_bowl.jpg"
                      alt={rec.name}
                      className="h-20 w-20 shrink-0 rounded-2xl object-cover"
                    />
                  </div>

                  {/* Time, Servings & Perishable Rescue */}
                  <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#4A4E5A] tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-[#7A162E]" />
                      {rec.prep_minutes}m prep &middot; {rec.cook_minutes}m cook
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-[#7A162E]" />
                      {rec.servings} serving{rec.servings === 1 ? "" : "s"}
                    </span>
                    {rec.perishable_used.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#7A162E]">
                        <Flame className="h-3.5 w-3.5" />
                        Uses {rec.perishable_used.join(", ")}
                      </span>
                    )}
                  </div>

                  {/* Macros */}
                  <div className="grid grid-cols-4 divide-x divide-[#E6E8EC] rounded-2xl bg-[#F7F8FA] py-3 text-center">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#686B78]">
                        Calories
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[#1C1E21]">
                        {rec.nutrition_per_serving.calories}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#686B78]">
                        Protein
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[#1C1E21]">
                        {rec.nutrition_per_serving.protein_g}g
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#686B78]">
                        Carbs
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[#1C1E21]">
                        {rec.nutrition_per_serving.carbs_g}g
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#686B78]">
                        Fat
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[#1C1E21]">
                        {rec.nutrition_per_serving.fat_g}g
                      </span>
                    </div>
                  </div>

                  {/* Exact Ingredients & Amounts */}
                  <div>
                    <p className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-[#1C1E21]">
                      Ingredients ({rec.ingredients.length})
                    </p>
                    <ul className="divide-y divide-[#F2F3F5] rounded-2xl border border-[#E6E8EC] bg-white px-4">
                      {rec.ingredients.map((ing) => (
                        <li
                          key={ing.name}
                          className="flex items-center justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {ing.in_fridge ? (
                              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#FFF1F2] text-[#7A162E]">
                                <Check className="h-3 w-3" />
                              </span>
                            ) : (
                              <span className="h-2 w-2 mx-1 shrink-0 rounded-full bg-[#D97706]" />
                            )}
                            <span className="font-semibold capitalize text-[#1C1E21]">
                              {ing.name}
                            </span>
                            {!ing.in_fridge && ing.healthy_swap && (
                              <span className="text-[11px] font-medium text-[#7A162E]">
                                (swap: {ing.healthy_swap})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold tabular-nums text-[#1C1E21]">
                              {ing.quantity ? `${ing.quantity} ${ing.unit ?? ""}` : "to taste"}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                ing.in_fridge
                                  ? "bg-[#FFF1F2] text-[#7A162E]"
                                  : "bg-[#FEF3C7] text-[#92400E]"
                              }`}
                            >
                              {ing.in_fridge ? "In fridge" : "Buy"}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* How to Make It */}
                  <div className="rounded-2xl border border-[#E6E8EC] bg-[#F7F8FA]">
                    <button
                      type="button"
                      onClick={() => setOpenStepsId(stepsOpen ? "__none__" : rec.id)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-extrabold uppercase tracking-wider text-[#1C1E21] cursor-pointer"
                    >
                      <span>How to Make It ({rec.instructions.length} steps)</span>
                      {stepsOpen ? (
                        <ChevronUp className="h-4 w-4 text-[#686B78]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-[#686B78]" />
                      )}
                    </button>
                    {stepsOpen && (
                      <ol className="space-y-2.5 border-t border-[#E6E8EC] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#374151] rounded-b-2xl">
                        {rec.instructions.map((step, stepIdx) => (
                          <li key={stepIdx} className="flex gap-2.5">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7A162E] text-[10px] font-bold text-white tabular-nums">
                              {stepIdx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-[#F2F3F5] pt-4">
                  {rec.missing_ingredients.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleSendMissing(rec)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#7A162E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#5E1023] transition cursor-pointer"
                    >
                      <ListPlus className="h-3.5 w-3.5" />
                      {isSent
                        ? "Added to Shopping List"
                        : `Add ${rec.missing_ingredients.length} Missing to Shopping List`}
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-[#7A162E]">
                      All ingredients ready in your fridge
                    </span>
                  )}

                  {onRecordAuditTrace && (
                    <button
                      type="button"
                      onClick={() => void onRecordAuditTrace(rec.kitchen_input)}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-[#E6E8EC] bg-[#F8F9FA] px-3 py-2 text-xs font-bold text-[#1A1416] hover:border-[#7A162E] hover:bg-[#FFF1F2] hover:text-[#7A162E] transition cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Save Audit Trace
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
