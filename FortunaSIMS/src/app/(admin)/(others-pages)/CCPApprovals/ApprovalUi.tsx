import { formatMoney, scopeKindLabel } from "@/components/cycle-count/ui";
import type { CcApprovalPlan } from "@/types/cycleCount";
import { signedQty } from "../RecountQueue/RecountUi";
import { Flag, HIDDEN } from "../ReconciliationVariance/ReconUi";

export const RISK_RULES: Record<string, string> = {
  "High Impact": "≥ plan high-value limit",
  "Threshold Exceeded": "above plan tolerance",
  "Recount Pending": "open or due recount",
};

export const riskLabel = (risk: string) => (RISK_RULES[risk] ? `${risk} (${RISK_RULES[risk]})` : risk);

export const decisionLabel = (decision: string) => (decision === "Hold" ? "On Hold" : decision);

export const historyLabel = (action: string) =>
  ({ SUBMITTED_FOR_APPROVAL: "Submitted for approval", APPROVED: "Approved", ON_HOLD: "On Hold", REJECTED: "Rejected" } as Record<string, string>)[action] || action;

export const scopeText = (p: CcApprovalPlan) => `${scopeKindLabel(p.scope_kind)}${p.scope_summary ? ` • ${p.scope_summary}` : ""}`;

export const hiddenNum = (value: number | null) => (value === null ? HIDDEN : value);
export const netQty = (p: CcApprovalPlan) => signedQty(p.net_variance_qty, HIDDEN);
export const netValue = (p: CcApprovalPlan) => (p.net_variance_value === null ? HIDDEN : formatMoney(p.net_variance_value));
export const adjustmentText = (p: CcApprovalPlan) =>
  p.adjustment_lines === null ? HIDDEN : `${p.adjustment_lines} line(s) • ${signedQty(p.net_adjustment_qty, HIDDEN)} • ${formatMoney(p.net_adjustment_value)}`;

export function RiskFlags({ plan, inline = false }: { plan: CcApprovalPlan; inline?: boolean }) {
  if (!plan.show_system_qty) return <Flag text={HIDDEN} tone="gray" />;
  const high = Number(plan.high_impact_lines);
  const over = Number(plan.threshold_lines);
  const recount = Number(plan.recount_pending_lines);
  return (
    <div className={inline ? "flex flex-wrap items-center gap-2" : "flex flex-col items-start gap-1"}>
      <span title={`High Impact: variance value ${RISK_RULES["High Impact"]}`}>
        {high > 0 ? <Flag text={`High Impact ${high}`} tone="amber" /> : <Flag text="No High Impact" tone="gray" />}
      </span>
      <span title={`Threshold: variance % ${RISK_RULES["Threshold Exceeded"]}`}>
        {over > 0 ? <Flag text={`Threshold ${over}`} tone="red" /> : <Flag text="Within Threshold" tone="gray" />}
      </span>
      {recount > 0 ? <Flag text={`Recount Pending ${recount}`} tone="blue" /> : <Flag text="No Recount Pending" tone="gray" />}
    </div>
  );
}

export function Eligibility({ plan }: { plan: CcApprovalPlan }) {
  return plan.can_decide ? (
    <div className="flex flex-col items-start gap-1">
      <Flag text="Eligible" tone="green" />
      <span className="text-xs text-gray-500 dark:text-gray-400">Ready to approve</span>
    </div>
  ) : (
    <div className="flex flex-col items-start gap-1">
      <Flag text="Not Eligible" tone="amber" />
      <span className="line-clamp-3 text-xs text-gray-500 dark:text-gray-400">{plan.decision_reason || "-"}</span>
    </div>
  );
}
