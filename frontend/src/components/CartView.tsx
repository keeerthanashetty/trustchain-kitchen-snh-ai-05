import { useState } from "react";
import { Check, Loader2, ShieldAlert, ShoppingBag, X } from "lucide-react";
import type { Cart } from "../types";
import { DecisionBadge } from "./DecisionBadge";

interface Props {
  cart: Cart | null;
  loading: boolean;
  onDecideCart: (cartId: string, approved: boolean, notes: string) => Promise<void>;
  onGoToCompare: () => void;
}

export function CartView({ cart, loading, onDecideCart, onGoToCompare }: Props) {
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleDecision = async (approved: boolean) => {
    if (!cart || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onDecideCart(cart.cart_id, approved, notes);
      setNotes("");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-[28px] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
        Syncing active cart...
      </div>
    );
  }

  if (!cart) {
    return (
      <div className="rounded-3xl border border-[#E6E8EC] bg-white p-12 text-center shadow-[0_2px_16px_rgba(0,0,0,0.03)]">
        <ShoppingBag className="mx-auto h-10 w-10 text-[#C4C7CF]" />
        <h2 className="mt-3 text-xl font-extrabold text-[#1C1E21]">Your Cart is Empty</h2>
        <p className="mt-1 text-sm font-medium text-[#686B78]">
          Pick a platform in Compare or order missing ingredients from a recipe.
        </p>
        <button
          type="button"
          onClick={onGoToCompare}
          className="mt-5 rounded-xl bg-[#0B7A5C] px-5 py-2.5 text-sm font-extrabold text-white hover:bg-[#09634A] cursor-pointer"
        >
          Compare Platforms
        </button>
      </div>
    );
  }

  const isPending = cart.status === "pending";
  const isAuditRejected = cart.audit.decision === "reject";

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">My Cart</h2>
            <span className="rounded-full bg-[#EBF7F3] px-3 py-1 text-[11px] font-extrabold uppercase text-[#0B7A5C]">
              {isPending ? "PENDING_APPROVAL" : cart.status.toUpperCase()}
            </span>
            {cart.platform && (
              <span className="rounded-full bg-[#111111] px-3 py-1 text-xs font-bold text-white">
                {cart.platform}
              </span>
            )}
          </div>
          <p className="mt-1 font-mono text-[11px] text-[#8E929E]">
            {cart.cart_id} · synced across refreshes
          </p>
        </div>
        <DecisionBadge decision={cart.decision} />
      </div>

      {isAuditRejected && (
        <div className="flex items-start gap-3 rounded-[24px] border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#7F1D1D]">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />
          <div>
            <p className="font-extrabold">Approval blocked by TrustChain policy</p>
            <p className="mt-0.5 text-xs font-medium text-[#B91C1C]">
              Risk score is {cart.risk_score}/100 (REJECT). Reject this cart or trim missing items before ordering.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
          <h3 className="mb-4 text-sm font-extrabold uppercase tracking-wide text-[#1C1E21]">
            Cart Items ({cart.items.length})
          </h3>
          <ul className="divide-y divide-[#F2F3F5]">
            {cart.items.map((item, idx) => (
              <li
                key={`${item.name}-${idx}`}
                className="flex items-center justify-between py-3 text-sm"
              >
                <div>
                  <span className="font-bold capitalize text-[#1C1E21]">{item.name}</span>
                  {item.quantity && (
                    <span className="ml-2 text-xs font-medium text-[#686B78]">
                      {item.quantity} {item.unit ?? ""}
                    </span>
                  )}
                </div>
                {item.healthy_swap && (
                  <span className="rounded-full bg-[#EBF7F3] px-2.5 py-0.5 text-xs font-bold text-[#0B7A5C]">
                    Swap: {item.healthy_swap}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5 rounded-[28px] bg-white p-6 shadow-[0_4px_24px_rgba(0,0,0,0.05)] space-y-5">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1C1E21]">
            TrustChain Cart Gate
          </h3>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl bg-[#F8F9FA] p-4">
              <span className="font-bold uppercase text-[#686B78]">Risk Score</span>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1C1E21]">
                {cart.risk_score}/100
              </p>
            </div>
            <div className="rounded-2xl bg-[#F8F9FA] p-4">
              <span className="font-bold uppercase text-[#686B78]">Confidence</span>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1C1E21]">
                {Math.round(cart.audit.calibrated_confidence * 100)}%
              </p>
            </div>
          </div>

          {isPending ? (
            <div className="space-y-3 pt-1">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional approval note..."
                className="w-full rounded-xl border border-[#E4E6EB] bg-[#F8F9FA] px-3.5 py-2.5 text-sm font-medium text-[#1C1E21] placeholder:text-[#8E929E] focus:border-[#0B7A5C] focus:bg-white focus:outline-none"
              />
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={isSubmitting || isAuditRejected}
                  onClick={() => void handleDecision(true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B7A5C] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#09634A] disabled:cursor-not-allowed disabled:opacity-40 transition cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Approve &amp; Order
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleDecision(false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FEF2F2] px-4 py-2.5 text-sm font-bold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-40 transition cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  Reject
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#F8F9FA] p-4 text-xs font-medium text-[#4A4E5A]">
              Decision: <strong className="text-[#1C1E21]">{cart.cart_decision ?? cart.status}</strong>
              {cart.decision_notes && <p className="mt-1">Notes: {cart.decision_notes}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
