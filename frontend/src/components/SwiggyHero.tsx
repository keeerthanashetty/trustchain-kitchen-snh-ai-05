import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  ChevronDown,
  HelpCircle,
  MapPin,
  Search,
  ShieldCheck,
} from "lucide-react";
import { CardFridgeArt } from "./SwiggyArtwork";

export type NavTabId = "fridge" | "recipes" | "ideal" | "compare" | "audit";

interface SwiggyHeroProps {
  activeTab: NavTabId;
  householdId: string;
  freshCount: number;
  recipeCount: number;
  compareItemCount: number;
  auditCount: number;
  onSelectTab: (tab: NavTabId) => void;
  onChangeHousehold: (id: string) => void;
  onOpenGuide: () => void;
  onQuickSearch: (query: string) => void;
}

export function SwiggyHero({
  activeTab,
  householdId,
  freshCount,
  recipeCount,
  compareItemCount,
  auditCount,
  onSelectTab,
  onChangeHousehold,
  onOpenGuide,
  onQuickSearch,
}: SwiggyHeroProps) {
  const [searchValue, setSearchValue] = useState("");

  const navItems: Array<{ id: NavTabId; label: string; badge?: number }> = [
    { id: "fridge", label: "Fridge", badge: freshCount > 0 ? freshCount : undefined },
    { id: "recipes", label: "Recipes" },
    { id: "ideal", label: "Weekly Plan" },
    { id: "compare", label: "Compare", badge: compareItemCount > 0 ? compareItemCount : undefined },
    { id: "audit", label: "Audit Log", badge: auditCount > 0 ? auditCount : undefined },
  ];

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    onQuickSearch(searchValue);
  };

  return (
    <header className="relative overflow-hidden bg-gradient-to-b from-[#4A0B1B] via-[#6B1228] to-[#831834] text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 top-16 h-72 w-72 rounded-full bg-[#FDA4AF]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-[#FBBF24]/10 blur-3xl"
      />

      {/* Swiggy-style Left Kraft Grocery Bag & Right Fresh Meal Plate */}
      <img
        src="/images/hero_grocery_bag.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none hidden lg:block absolute -left-16 top-24 w-60 xl:-left-10 xl:w-72 -rotate-12 drop-shadow-2xl select-none"
      />
      <img
        src="/images/hero_meal_plate.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none hidden lg:block absolute -right-14 top-20 w-56 xl:-right-8 xl:w-68 drop-shadow-2xl select-none"
      />

      <div className="relative mx-auto max-w-6xl px-5 pt-4 pb-8 sm:px-8">
        {/* Top Navbar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onSelectTab("fridge")}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#7A162E] shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="font-display block text-xl font-extrabold leading-none tracking-tight text-white">
                TrustChain
              </span>
              <span className="text-[11px] font-medium text-rose-100/85">
                Kitchen &amp; Groceries
              </span>
            </div>
          </button>

          <nav className="order-3 flex w-full items-center gap-1 overflow-x-auto pt-2 md:order-2 md:w-auto md:pt-0">
            {navItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  data-tour-tab={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                    isActive
                      ? "bg-white text-[#6B1228] shadow-sm"
                      : "text-rose-50/90 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                        isActive
                          ? "bg-[#7A162E] text-white"
                          : "bg-white/20 text-white"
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
              onClick={onOpenGuide}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/20 transition cursor-pointer"
              title="Open walkthrough guide"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Guide</span>
            </button>
          </div>
        </div>

        {/* Centered Hero Headline */}
        <div className="mx-auto mt-8 max-w-3xl text-center">
          <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[42px]">
            Scan your fridge &amp; groceries.
            <br />
            Cook smarter. Restock in minutes.
          </h1>

          {/* Dual Pill Bar */}
          <form
            onSubmit={handleSearchSubmit}
            className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <div className="relative flex items-center rounded-2xl bg-white px-4 py-3 text-[#1A1416] shadow-lg sm:w-60">
              <MapPin className="mr-2.5 h-4 w-4 shrink-0 text-[#7A162E]" />
              <select
                aria-label="Select household"
                value={householdId}
                onChange={(e) => onChangeHousehold(e.target.value)}
                className="w-full appearance-none bg-transparent pr-6 text-xs font-bold text-[#1A1416] focus:outline-none cursor-pointer"
              >
                <option value="default">Home Pantry (default)</option>
                <option value="family-demo">Family Demo</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 h-4 w-4 text-[#686B78]" />
            </div>

            <div className="relative flex flex-1 items-center rounded-2xl bg-white px-4 py-3 text-[#1A1416] shadow-lg">
              <input
                type="text"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder="Search for groceries, fridge items, or recipes..."
                className="w-full bg-transparent pr-8 text-xs font-semibold text-[#1A1416] placeholder:text-[#7E828E] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Search groceries"
                className="absolute right-3.5 rounded-lg p-1 text-[#686B78] hover:text-[#7A162E] cursor-pointer"
              >
                <Search className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>

        {/* 3 Crisp White Elevated Feature Cards */}
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Card 1: Fridge Scanner */}
          <button
            type="button"
            onClick={() => onSelectTab("fridge")}
            className={`group relative flex min-h-[172px] flex-col justify-between overflow-hidden rounded-[26px] bg-white p-5 text-left text-[#1A1416] shadow-xl transition-all duration-200 hover:-translate-y-1 cursor-pointer ${
              activeTab === "fridge" ? "ring-3 ring-[#FBBF24]" : ""
            }`}
          >
            <div>
              <h2 className="font-display text-lg font-black tracking-tight text-[#1E2226]">
                FRIDGE SCANNER
              </h2>
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-[#686B78]">
                UPLOAD PHOTO &amp; DETECT ITEMS
              </p>
              <span className="mt-2.5 inline-block rounded-full bg-[#FFF1F2] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#7A162E]">
                {freshCount > 0 ? `${freshCount} ITEMS IN FRIDGE` : "READY TO SCAN"}
              </span>
            </div>

            <div className="mt-4 flex items-end justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#7A162E] text-white transition-transform group-hover:translate-x-1">
                <ArrowRight className="h-4 w-4" />
              </span>
              <CardFridgeArt className="h-20 w-20 -mb-1 -mr-1 transition-transform duration-300 group-hover:scale-105" />
            </div>
          </button>

          {/* Card 2: Smart Recipes */}
          <button
            type="button"
            onClick={() => onSelectTab("recipes")}
            className={`group relative flex min-h-[172px] flex-col justify-between overflow-hidden rounded-[26px] bg-white p-5 text-left text-[#1A1416] shadow-xl transition-all duration-200 hover:-translate-y-1 cursor-pointer ${
              activeTab === "recipes" ? "ring-3 ring-[#FBBF24]" : ""
            }`}
          >
            <div>
              <h2 className="font-display text-lg font-black tracking-tight text-[#1E2226]">
                SMART RECIPES
              </h2>
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-[#686B78]">
                COOK FROM YOUR FRIDGE
              </p>
              <span className="mt-2.5 inline-block rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#92400E]">
                {recipeCount} VERIFIED MEALS
              </span>
            </div>

            <div className="mt-4 flex items-end justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#7A162E] text-white transition-transform group-hover:translate-x-1">
                <ArrowRight className="h-4 w-4" />
              </span>
              <img
                src="/images/meal_bowl.jpg"
                alt="Fresh meal bowl"
                className="h-20 w-20 -mb-1 -mr-1 rounded-full object-cover ring-4 ring-[#FFE4E6] shadow-md transition-transform duration-300 group-hover:scale-105"
              />
            </div>
          </button>

          {/* Card 3: Grocery Compare */}
          <button
            type="button"
            onClick={() => onSelectTab("compare")}
            className={`group relative flex min-h-[172px] flex-col justify-between overflow-hidden rounded-[26px] bg-white p-5 text-left text-[#1A1416] shadow-xl transition-all duration-200 hover:-translate-y-1 cursor-pointer ${
              activeTab === "compare" ? "ring-3 ring-[#FBBF24]" : ""
            }`}
          >
            <div>
              <h2 className="font-display text-lg font-black tracking-tight text-[#1E2226]">
                GROCERY COMPARE
              </h2>
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-[#686B78]">
                BLINKIT · ZEPTO · INSTAMART
              </p>
              <span className="mt-2.5 inline-block rounded-full bg-[#FFF1F2] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#7A162E]">
                {compareItemCount > 0 ? `${compareItemCount} ITEMS TO RESTOCK` : "BEST BASKET PRICE"}
              </span>
            </div>

            <div className="mt-4 flex items-end justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#7A162E] text-white transition-transform group-hover:translate-x-1">
                <ArrowRight className="h-4 w-4" />
              </span>
              <img
                src="/images/card_grocery_basket.png"
                alt="Fresh grocery basket"
                className="h-22 w-24 -mb-2 -mr-1 object-contain transition-transform duration-300 group-hover:scale-105"
              />
            </div>
          </button>
        </div>
      </div>
    </header>
  );
}
