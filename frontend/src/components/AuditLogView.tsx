import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Fingerprint,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type { AuditHistoryResponse } from "../types";
import { DecisionBadge } from "./DecisionBadge";

interface Props {
  history: AuditHistoryResponse | null;
  loading: boolean;
  onSubmitFeedback: (traceId: string, approved: boolean, notes: string) => Promise<void>;
  onSubmitItemFeedback: (traceId: string, itemIndex: number, accurate: boolean) => Promise<void>;
}

export function AuditLogView({ history, loading, onSubmitFeedback, onSubmitItemFeedback }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [submittingItemKey, setSubmittingItemKey] = useState<string | null>(null);

  const traces = history?.traces ? [...history.traces].reverse() : [];
  const calibration = history?.calibration;

  const handleFeedback = async (traceId: string, approved: boolean) => {
    setSubmittingId(traceId);
    try {
      await onSubmitFeedback(
        traceId,
        approved,
        approved ? "Confirmed accurate by user" : "Flagged discrepancy by user"
      );
    } finally {
      setSubmittingId(null);
    }
  };

  const handleItemFeedback = async (traceId: string, itemIndex: number, accurate: boolean) => {
    const key = `${traceId}:${itemIndex}`;
    setSubmittingItemKey(key);
    try {
      await onSubmitItemFeedback(traceId, itemIndex, accurate);
    } finally {
      setSubmittingItemKey(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E6E8EC] pb-5">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-[#1A1416]">
            TrustChain Self-Auditing Engine
          </h2>
          <p className="mt-1 text-sm font-medium text-[#686B78]">
            Verifiable evidence traces, SHA-256 provenance digests, and human-in-the-loop confidence calibration.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F2] px-3 py-1.5 text-xs font-extrabold text-[#7A162E]">
          <ShieldCheck className="h-4 w-4" />
          SNH-AI-05 Engine Active
        </span>
      </div>

      {/* Live Calibration Metrics */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
            Audit Traces
          </span>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1A1416]">
            {traces.length}
          </p>
        </div>

        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
            Human Feedback
          </span>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#1A1416]">
            {calibration?.feedback_count ?? 0}
          </p>
        </div>

        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
            Approval Rate
          </span>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#7A162E]">
            {calibration?.approval_rate !== null && calibration?.approval_rate !== undefined
              ? `${Math.round(calibration.approval_rate * 100)}%`
              : "—"}
          </p>
        </div>

        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
            Calibrated Confidence
          </span>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#7A162E]">
            {calibration?.calibrated_confidence !== null &&
            calibration?.calibrated_confidence !== undefined
              ? `${Math.round(calibration.calibrated_confidence * 100)}%`
              : "Base"}
          </p>
        </div>
      </div>

      {/* Trace History List */}
      {loading && traces.length === 0 ? (
        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
          Loading audit traces...
        </div>
      ) : traces.length === 0 ? (
        <div className="rounded-3xl border border-[#E6E8EC] bg-white p-12 text-center text-sm font-medium text-[#686B78]">
          No audit traces recorded yet. Upload a fridge photo or save a recipe audit trace to inspect SHA-256 provenance, evidence checks, and confidence calibration.
        </div>
      ) : (
        <div className="space-y-4">
          {traces.map((trace, idx) => {
            const isOpen = expandedId === trace.trace_id || (expandedId === null && idx === 0);
            const isSubmitting = submittingId === trace.trace_id;
            return (
              <article
                key={trace.trace_id}
                className="overflow-hidden rounded-3xl border border-[#E6E8EC] bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? "__none__" : trace.trace_id)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left hover:bg-[#F8F9FA] transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-sm font-extrabold text-[#1A1416]">
                        {trace.recipe_name}
                      </span>
                      <DecisionBadge decision={trace.decision} />
                      <span className="rounded-full bg-[#F8F9FA] border border-[#E6E8EC] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-[#4A4E5A]">
                        Risk {trace.risk_score}/100 · Conf {Math.round(trace.calibrated_confidence * 100)}%
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[#686B78] truncate">
                      {trace.trace_id} · {new Date(trace.created_at).toLocaleString()}
                      {trace.trace_hash ? ` · sha256:${trace.trace_hash.slice(0, 12)}` : ""}
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-[#686B78]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#686B78]" />
                  )}
                </button>

                {isOpen && (
                  <div className="border-t border-[#E6E8EC] bg-[#F8F9FA] px-6 py-4 space-y-4 text-xs">
                    {/* Evidence Checks */}
                    <div>
                      <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-[#686B78]">
                        Evidence Checks ({trace.evidence.length})
                      </p>
                      <ul className="space-y-1.5">
                        {trace.evidence.map((ev, eIdx) => {
                          const itemKey = `${trace.trace_id}:${eIdx}`;
                          const isItemBusy = submittingItemKey === itemKey;
                          const itemFeedback = ev.feedback;
                          return (
                            <li
                              key={eIdx}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6E8EC] bg-white px-3 py-2.5"
                            >
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                <CheckCircle2
                                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                    ev.result === "available" ||
                                    ev.result === "within_target" ||
                                    ev.result === "fresh"
                                      ? "text-[#7A162E]"
                                      : "text-[#D97706]"
                                  }`}
                                />
                                <div className="min-w-0">
                                  <span className="font-bold uppercase text-[10px] text-[#686B78]">
                                    {ev.check} · {ev.result}
                                  </span>
                                  <p className="font-medium text-[#1A1416]">{ev.detail}</p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isItemBusy}
                                  onClick={() => void handleItemFeedback(trace.trace_id, eIdx, true)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                                    itemFeedback?.accurate === true
                                      ? "border-[#047857] bg-[#ECFDF5] text-[#047857]"
                                      : "border-[#E6E8EC] bg-white text-[#4A4E5A] hover:border-[#047857] hover:text-[#047857]"
                                  }`}
                                >
                                  <ThumbsUp className="h-3 w-3" />
                                  Accurate
                                </button>
                                <button
                                  type="button"
                                  disabled={isItemBusy}
                                  onClick={() => void handleItemFeedback(trace.trace_id, eIdx, false)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer disabled:opacity-50 ${
                                    itemFeedback?.accurate === false
                                      ? "border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]"
                                      : "border-[#E6E8EC] bg-white text-[#4A4E5A] hover:border-[#DC2626] hover:text-[#DC2626]"
                                  }`}
                                >
                                  <ThumbsDown className="h-3 w-3" />
                                  Not Accurate
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    {/* Provenance + Human Feedback */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E8EC] pt-3">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#686B78]">
                        <Fingerprint className="h-3.5 w-3.5 text-[#7A162E]" />
                        <span>
                          {trace.trace_hash
                            ? `SHA-256: ${trace.trace_hash.slice(0, 24)}...`
                            : `Trace: ${trace.trace_id}`}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {trace.feedback ? (
                          <span
                            className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                              trace.feedback.approved
                                ? "bg-[#FFF1F2] text-[#7A162E]"
                                : "bg-[#FEF2F2] text-[#DC2626]"
                            }`}
                          >
                            Feedback: {trace.feedback.approved ? "Confirmed Accurate" : "Flagged"}
                          </span>
                        ) : null}

                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => void handleFeedback(trace.trace_id, true)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-bold text-[#1A1416] hover:border-[#7A162E] hover:bg-[#FFF1F2] hover:text-[#7A162E] disabled:opacity-50 transition cursor-pointer"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                          Accurate
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={() => void handleFeedback(trace.trace_id, false)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-bold text-[#1A1416] hover:border-[#DC2626] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-50 transition cursor-pointer"
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                          Flag
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
