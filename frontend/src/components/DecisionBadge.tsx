export function DecisionBadge({ decision }: { decision: string }) {
  const normalized = decision.toLowerCase();
  if (normalized === "approve") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1F2] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#7A162E]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#7A162E]" />
        Approve
      </span>
    );
  }
  if (normalized === "review") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF9EC] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#A16207]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" />
        Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF2F2] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-[#DC2626]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" />
      Reject
    </span>
  );
}
