import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";

interface TourStep {
  target: string;
  title: string;
  description: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    target: "fridge",
    title: "1. Fridge & Scanner",
    description:
      "Upload or drop a photo of your fridge. Fresh items sync here, and any rotten produce is flagged and auto-added to your shopping list.",
  },
  {
    target: "recipes",
    title: "2. Recipes",
    description:
      "Get meal ideas built from your fresh stock with exact ingredient amounts, macros, and step-by-step cooking instructions.",
  },
  {
    target: "ideal",
    title: "3. Weekly Plan",
    description:
      "Save your household's recurring staples (like milk, eggs, or beans) to automatically spot what is missing each week.",
  },
  {
    target: "compare",
    title: "4. Compare & App Search",
    description:
      "Compare unified shopping list totals across Blinkit, Zepto, and Swiggy Instamart—or search any item directly inside those apps.",
  },
  {
    target: "cart",
    title: "5. My Cart",
    description:
      "Review your staged basket and approve or reject the order before it gets logged.",
  },
  {
    target: "orders",
    title: "6. Orders",
    description:
      "View all your approved grocery orders and their itemized history in one place.",
  },
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export function TutorialOverlay({ isOpen, onClose }: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const [coords, setCoords] = useState<{ left: number; top: number; arrowLeft: number } | null>(
    null
  );

  const step = TOUR_STEPS[stepIndex];

  useEffect(() => {
    if (!isOpen) return;
    setStepIndex(0);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      const el = document.querySelector(`[data-tour-tab="${step.target}"]`) as HTMLElement | null;
      if (!el) {
        setCoords({
          left: Math.max(16, window.innerWidth / 2 - 170),
          top: 90,
          arrowLeft: 170,
        });
        return;
      }
      const rect = el.getBoundingClientRect();
      const cardWidth = Math.min(340, window.innerWidth - 32);
      const centerX = rect.left + rect.width / 2;
      const left = Math.min(
        Math.max(16, centerX - cardWidth / 2),
        window.innerWidth - cardWidth - 16
      );
      const arrowLeft = Math.min(Math.max(20, centerX - left), cardWidth - 20);
      setCoords({
        left,
        top: rect.bottom + 14,
        arrowLeft,
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, step.target]);

  if (!isOpen || !coords) return null;

  const isLast = stepIndex === TOUR_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 bg-[#111111]/35 backdrop-blur-[1px]">
      <div
        style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
        className="fixed w-[340px] max-w-[calc(100vw-32px)] rounded-2xl border border-[#E6E8EC] bg-white p-5 shadow-2xl"
      >
        {/* Pointing Arrow */}
        <div
          style={{ left: `${coords.arrowLeft}px` }}
          className="absolute -top-3.5 -translate-x-1/2 text-white drop-shadow-sm"
        >
          <svg width="26" height="16" viewBox="0 0 26 16" fill="none">
            <path d="M13 0L26 16H0L13 0Z" fill="#0B7A5C" />
          </svg>
        </div>

        <div className="flex items-start justify-between gap-2">
          <span className="rounded-full bg-[#EBF7F3] px-2.5 py-0.5 text-[11px] font-bold text-[#0B7A5C] tabular-nums">
            Quick Tour &middot; {stepIndex + 1}/{TOUR_STEPS.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#686B78] hover:bg-[#F4F5F7] hover:text-[#1C1E21] cursor-pointer"
            aria-label="Skip tutorial"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="mt-2.5 text-base font-extrabold text-[#1C1E21]">{step.title}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-[#4A4E5A]">{step.description}</p>

        <div className="mt-4 flex items-center justify-between border-t border-[#F2F3F5] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-[#686B78] hover:text-[#1C1E21] cursor-pointer"
          >
            Skip
          </button>
          <div className="flex items-center gap-2">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => i - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs font-bold text-[#1C1E21] hover:bg-[#F4F5F7] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (isLast ? onClose() : setStepIndex((i) => i + 1))}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0B7A5C] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09634A] cursor-pointer"
            >
              {isLast ? "Got it" : "Next"}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
