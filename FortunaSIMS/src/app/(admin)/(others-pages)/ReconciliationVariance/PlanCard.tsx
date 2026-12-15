"use client";

import { CheckCheck, RotateCcw, Send } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { STAT_AMBER, STAT_BLUE, StatLine } from "@/components/cycle-count/StatLine";
import { ApprovalBadge, PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import { asideCardCls, btnBlue, btnGreen, btnOutline, cx, formatDateTime, formatMoney, helperCls } from "@/components/cycle-count/ui";
import type { CcReconPlan } from "@/types/cycleCount";
import { rulesText, signedQty } from "../RecountQueue/RecountUi";
import { HIDDEN } from "./ReconUi";

type PlanRef = { id: string; no: string; sub: string; status: string };
type Action = "reconcile" | "reopen" | "submit";

type Props = {
  tab: string;
  plan: CcReconPlan | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  plans: PlanRef[];
  pickedId: string;
  onPick: (id: string) => void;
  dirty: boolean;
  onAction: (action: Action) => void;
};

const hidden = (value: number | null, format: (v: number) => string | number = (v) => v) => (value === null ? HIDDEN : format(value));

export default function PlanCard({ tab, plan, loading, error, onRetry, plans, pickedId, onPick, dirty, onAction }: Props) {
  const onRecon = tab === "reconciliation";
  const blockers = plan
    ? [
        plan.open_tasks > 0 && `${plan.open_tasks} open task(s)`,
        plan.uncounted_lines > 0 && `${plan.uncounted_lines} uncounted line(s)`,
        Number(plan.recount_due_lines) > 0 && `${plan.recount_due_lines} recount due`,
        Number(plan.undecided_lines) > 0 && `${plan.undecided_lines} undecided`,
      ].filter(Boolean)
    : [];

  return (
    <div className={asideCardCls}>
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-gray-800 dark:text-white">{onRecon && plan ? "Plan Status" : "Plan Status (Reference)"}</h3>
        <span className="h-2 w-2 rounded-full bg-blue-light-500" />
      </div>

      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} onRetry={onRetry} />
        </div>
      )}
      {loading && <div className="mt-3 h-48 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}

      {onRecon && plan ? (
        <div className="mt-3 space-y-3 text-sm">
          <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold text-gray-900 dark:text-white/90">{plan.count_number}</div>
                <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                  {plan.warehouse_code} • {plan.plan_type} • {plan.count_mode}
                </div>
              </div>
              <PlanStatusBadge status={plan.count_status} />
            </div>
            {plan.approval_status && (
              <div className="mt-2">
                <ApprovalBadge status={plan.approval_status} />
              </div>
            )}
            <div className={cx(helperCls, "mt-2")}>{rulesText(plan)}</div>
          </div>
          <div className="space-y-2.5 dark:text-gray-200">
            <StatLine label="Counted Lines" value={`${plan.counted_lines} / ${plan.line_count}`} tone={STAT_BLUE} />
            <StatLine label="Variance Lines" value={hidden(plan.variance_lines)} tone={STAT_BLUE} />
            <StatLine label="Undecided" value={hidden(plan.undecided_lines)} tone={STAT_AMBER} />
            <StatLine label="Recount Due" value={hidden(plan.recount_due_lines)} tone={STAT_AMBER} />
            <StatLine label="Open Tasks" value={plan.open_tasks} tone={STAT_AMBER} />
            <StatLine label="Net Variance Qty" value={plan.net_variance_qty === null ? HIDDEN : signedQty(plan.net_variance_qty, "-")} tone={STAT_BLUE} />
            <StatLine label="Net Variance Value" value={hidden(plan.net_variance_value, formatMoney)} tone={STAT_BLUE} />
          </div>
          {plan.count_status === "In Progress" && (
            <div
              className={cx(
                "rounded-xl border px-3 py-2 text-xs font-medium",
                plan.ready_to_reconcile
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                  : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
              )}
            >
              {plan.ready_to_reconcile ? "Ready to reconcile." : `Not ready: ${blockers.join(", ") || "check the lines"}.`}
            </div>
          )}
          {plan.reconciled_at && <div className={helperCls}>Reconciled by {plan.reconciled_by_name || "-"} • {formatDateTime(plan.reconciled_at)}</div>}
          {plan.decision_block === "hidden" && <div className={helperCls}>Blind plan still counting and you counted in it: quantities stay hidden.</div>}
          <div className="flex flex-col gap-2">
            {plan.actions.reconcile && (
              <button type="button" className={btnGreen} onClick={() => onAction("reconcile")} disabled={dirty} title={dirty ? "Save or discard the decisions first" : undefined}>
                <CheckCheck size={16} /> Reconcile
              </button>
            )}
            {plan.actions.reopen && (
              <button type="button" className={btnOutline} onClick={() => onAction("reopen")}>
                <RotateCcw size={16} /> Reopen
              </button>
            )}
            {plan.actions.submitApproval && (
              <button type="button" className={btnBlue} onClick={() => onAction("submit")} disabled={dirty}>
                <Send size={16} /> Submit for Approval
              </button>
            )}
          </div>
        </div>
      ) : (
        !loading && (
          <div className="mt-3 space-y-2 text-sm">
            {onRecon && <p className={helperCls}>Pick a plan to reconcile (In Progress or Reconciled).</p>}
            <div className="custom-scrollbar max-h-80 space-y-2 overflow-y-auto pr-1">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPick(p.id)}
                  className={cx(
                    "flex w-full items-start justify-between gap-2 rounded-xl border p-3 text-left transition-[border-color,background-color] duration-200 hover:border-blue-light-300 hover:bg-blue-light-25 dark:hover:bg-white/5",
                    p.id === pickedId ? "border-blue-light-400 bg-blue-light-25 dark:border-blue-light-500/50 dark:bg-white/5" : "border-gray-200 dark:border-gray-800"
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-gray-900 dark:text-white/90">{p.no}</span>
                    <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{p.sub}</span>
                  </span>
                  <PlanStatusBadge status={p.status} />
                </button>
              ))}
              {plans.length === 0 && <p className={helperCls}>No plans with counted lines.</p>}
            </div>
          </div>
        )
      )}
    </div>
  );
}
