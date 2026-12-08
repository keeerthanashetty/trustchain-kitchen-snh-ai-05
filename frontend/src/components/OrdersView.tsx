import { useState } from "react";
import { ChevronDown, ChevronUp, Receipt } from "lucide-react";
import type { Order } from "../types";
import { DecisionBadge } from "./DecisionBadge";

interface Props {
  orders: Order[];
  loading: boolean;
}

export function OrdersView({ orders, loading }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="rounded-[28px] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
        Loading order history...
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-[#E6E8EC] pb-5">
        <h2 className="text-2xl font-extrabold tracking-tight text-[#1C1E21]">Order History</h2>
        <p className="mt-1 text-sm font-medium text-[#686B78]">
          Approved grocery orders paired with their TrustChain audit traces.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-[28px] bg-white p-12 text-center shadow-[0_4px_24px_rgba(0,0,0,0.05)]">
          <Receipt className="mx-auto h-10 w-10 text-[#C4C7CF]" />
          <p className="mt-3 text-base font-extrabold text-[#1C1E21]">No orders placed yet</p>
          <p className="mt-1 text-xs font-medium text-[#686B78]">
            Approve a pending cart in My Cart to log an order here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {[...orders].reverse().map((order, idx) => {
            const isOpen = expandedId === order.order_id || (expandedId === null && idx === 0);
            return (
              <div
                key={order.order_id}
                className="overflow-hidden rounded-[24px] bg-white shadow-[0_4px_20px_rgba(0,0,0,0.04)]"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? "__none__" : order.order_id)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left hover:bg-[#F8F9FA] transition cursor-pointer"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-extrabold text-[#1C1E21]">
                        Order #{order.order_id.slice(0, 8)}
                      </span>
                      {order.platform && (
                        <span className="rounded-full bg-[#111111] px-2.5 py-0.5 text-[11px] font-bold text-white">
                          {order.platform}
                        </span>
                      )}
                      <DecisionBadge decision={order.decision} />
                    </div>
                    <p className="mt-1 text-xs font-medium tabular-nums text-[#686B78]">
                      {new Date(order.created_at).toLocaleString()} &middot; {order.items.length}{" "}
                      item{order.items.length === 1 ? "" : "s"} &middot; Risk {order.risk_score}/100
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 text-[#686B78]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#686B78]" />
                  )}
                </button>
                {isOpen && (
                  <div className="border-t border-[#F2F3F5] bg-[#F8F9FA] px-6 py-4 text-xs space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {order.items.map((item, itemIdx) => (
                        <span
                          key={`${item.name}-${itemIdx}`}
                          className="rounded-full bg-white px-3 py-1 font-bold capitalize text-[#1C1E21] shadow-2xs"
                        >
                          {item.name}
                          {item.quantity ? ` (${item.quantity} ${item.unit ?? ""})` : ""}
                        </span>
                      ))}
                    </div>
                    <p className="font-mono text-[11px] text-[#8E929E]">
                      Trace ID: {order.audit.trace_id}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
