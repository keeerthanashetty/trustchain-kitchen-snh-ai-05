import { useState } from "react";
import {
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Users,
  Utensils,
} from "lucide-react";
import { getFoodEmoji } from "../foodIcons";
import type { StrictRecipe } from "../types";
import { HealthBadge } from "./HealthBadge";

interface Box2StrictRecipesProps {
  recipes: StrictRecipe[];
  activeIngredientCount: number;
  loading: boolean;
  onLogRecipe: (recipe: StrictRecipe) => Promise<void>;
}

export function Box2StrictRecipes({
  recipes,
  activeIngredientCount,
  loading,
  onLogRecipe,
}: Box2StrictRecipesProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const [loggedIds, setLoggedIds] = useState<Set<string>>(new Set());

  const handleEat = async (recipe: StrictRecipe) => {
    setLoggingId(recipe.id);
    try {
      await onLogRecipe(recipe);
      setLoggedIds((prev) => new Set(prev).add(recipe.id));
    } finally {
      setLoggingId(null);
    }
  };

  return (
    <section className="flex flex-col rounded-3xl border-2 border-amber-200/90 bg-white/95 p-5 shadow-lg shadow-amber-900/5 transition-all duration-300 hover:shadow-xl hover:shadow-amber-900/10">
      {/* Box Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-lg font-extrabold text-white shadow-md shadow-orange-500/25">
            2
          </span>
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900">
              Cook Right Now
            </h2>
            <p className="text-xs font-medium text-orange-700">
              Strictly from your detected fridge items
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-orange-100 to-amber-100 px-3 py-1 text-[11px] font-extrabold text-orange-800 border border-orange-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-orange-600" />
          100% Fridge-Only
        </span>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
          <span className="text-4xl animate-float-slow">🍳</span>
          <p className="text-sm font-bold text-orange-800">
            Matching strict recipes to your {activeIngredientCount} items...
          </p>
        </div>
      ) : activeIngredientCount < 2 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-amber-200 bg-amber-50/50 p-6 text-center">
          <ChefHat className="h-8 w-8 text-amber-500" />
          <p className="text-sm font-bold text-zinc-800">
            Need at least 2 active ingredients
          </p>
          <p className="text-xs text-zinc-500">
            Scan your fridge or toggle on ingredients in Box 1 to unlock zero-extra-ingredient recipes.
          </p>
        </div>
      ) : recipes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-amber-200 bg-amber-50/50 p-6 text-center">
          <span className="text-3xl">🥗</span>
          <p className="text-sm font-bold text-zinc-800">No strict recipe match yet</p>
          <p className="text-xs text-zinc-500">
            Try toggling on more items in Box 1.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5 overflow-y-auto pr-0.5">
          {recipes.map((recipe) => {
            const isOpen = expandedId === recipe.id;
            const isLogging = loggingId === recipe.id;
            const justLogged = loggedIds.has(recipe.id);
            const totalMins = recipe.prep_minutes + recipe.cook_minutes;
            const health = recipe.health_evaluation;

            return (
              <article
                key={recipe.id}
                className="animate-pop-in rounded-2xl border border-amber-200/90 bg-gradient-to-br from-white via-amber-50/30 to-orange-50/40 p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-xl">
                      {getFoodEmoji(recipe.ingredients[0]?.name ?? recipe.name)}
                    </span>
                    <div>
                      <h3 className="text-sm font-extrabold text-zinc-900 leading-snug">
                        {recipe.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-zinc-600 leading-relaxed">
                        {recipe.description}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Health Classification Badge + 1-line reason */}
                {health && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200/70 bg-white/85 px-2.5 py-1.5">
                    <HealthBadge
                      classification={health.classification}
                      score={health.score}
                    />
                    <span className="text-[11px] font-medium text-zinc-600">
                      {health.reason}
                    </span>
                  </div>
                )}

                {/* Meta & Macros */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-zinc-700 border border-amber-200/70">
                    <Clock className="h-3 w-3 text-orange-500" />
                    {totalMins} min
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-zinc-700 border border-amber-200/70">
                    <Users className="h-3 w-3 text-orange-500" />
                    {recipe.servings} serv
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-orange-100/80 px-2 py-1 text-orange-900">
                    <Flame className="h-3 w-3 text-orange-600" />
                    {recipe.nutrition_per_serving.calories} kcal · {recipe.nutrition_per_serving.protein_g}g protein
                  </span>
                </div>

                {/* Strict Ingredients Used */}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {recipe.ingredients.map((ing) => (
                    <span
                      key={ing.name}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                    >
                      <span>{getFoodEmoji(ing.name)}</span>
                      <span className="capitalize">{ing.name}</span>
                      {ing.quantity && (
                        <span className="opacity-70">
                          {ing.quantity}
                          {ing.unit ? ` ${ing.unit}` : ""}
                        </span>
                      )}
                    </span>
                  ))}
                </div>

                {/* Actions: View Steps + I Ate This */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : recipe.id)}
                    className="flex flex-1 items-center justify-between rounded-xl bg-amber-100/70 px-3 py-2 text-xs font-bold text-amber-900 transition-colors hover:bg-amber-200/70 cursor-pointer"
                  >
                    <span>
                      {isOpen
                        ? "Hide steps"
                        : `View ${recipe.instructions.length} steps`}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleEat(recipe)}
                    disabled={isLogging}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold shadow-sm transition-all active:scale-95 disabled:opacity-60 cursor-pointer ${
                      justLogged
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-gradient-to-r from-emerald-500 to-green-600 text-white hover:from-emerald-600 hover:to-green-700"
                    }`}
                  >
                    {justLogged ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Logged · Log Again</span>
                      </>
                    ) : (
                      <>
                        <Utensils className="h-3.5 w-3.5" />
                        <span>{isLogging ? "Logging..." : "I Ate This"}</span>
                      </>
                    )}
                  </button>
                </div>

                {isOpen && (
                  <ol className="mt-2.5 space-y-1.5 rounded-xl bg-white/90 p-3 text-xs text-zinc-700 border border-amber-100">
                    {recipe.instructions.map((step, i) => (
                      <li key={i} className="flex gap-2 leading-relaxed">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-orange-500 text-[10px] font-extrabold text-white mt-0.5">
                          {i + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
