"use client";

import { useState } from "react";
import { BadgeCheck, Save } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { ApprovalBadge, PlanStatusBadge, QueueStatusBadge } from "@/components/cycle-count/StatusBadge";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnBlue, btnOutline, btnRed, cx, errorTextCls, formatDate, formatDateTime, formatQty, helperCls, inputCls, labelCls, segIdleCls, segOnCls, subCardCls, tableWrapCls, thCls, trCls } from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcApprovalDecision, CcApprovalOptions, CcApprovalPlan, CcMe } from "@/types/cycleCount";
import { qtyTone, RecountDialog, rulesText, signedQty, SummaryRow } from "../RecountQueue/RecountUi";
import { Flag, HIDDEN, LineFlags, PercentPill, ReconStatusBadge, valueText } from "../ReconciliationVariance/ReconUi";
import { adjustmentText, decisionLabel, hiddenNum, historyLabel, netQty, netValue, RiskFlags, scopeText } from "./ApprovalUi";

type Props = {
  row: CcApprovalPlan;
  me: CcMe;
  decisions: CcApprovalOptions["decisions"];
  onDone: (message: string) => void;
  onClose: () => void;
};

const REMARKS_MAX = 1000;
const LINE_HEADS = ["Item", "Scope", "System", "Final", "Var", "%", "Value", "Recount", "Recon", "Flags"];
const RIGHT = new Set(["System", "Final", "Var", "%", "Value"]);

export default function ApprovalDialog({ row, me, decisions, onDone, onClose }: Props) {
  const detail = useCcQuery(`approval-${row.cycle_count_id}`, (signal) => ccApi.approvalPlan(row.cycle_count_id, signal));
  const data = detail.data?.data;
  const plan = data?.plan || row;
  const [decision, setDecision] = useState<CcApprovalDecision | "">("");
  const [remarks, setRemarks] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editable = plan.can_decide && !busy && Boolean(data);
  const problemFor = (d: CcApprovalDecision | "") => {
    if (!d) return "Choose Approve, On Hold or Reject.";
    if (decisions.find((x) => x.decision === d)?.remarks_required && !remarks.trim()) return `Remarks are required for ${decisionLabel(d)}.`;
    return null;
  };
  const problem = problemFor(decision);

  const submit = async (d: CcApprovalDecision | "") => {
    setTouched(true);
    if (d !== decision) setDecision(d);
    if (!d || problemFor(d)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ccApi.decideApproval(plan.cycle_count_id, d, remarks.trim());
      onDone(result.message);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const shown = (value: number | null, hide: boolean) => (hide ? HIDDEN : formatQty(value));
  const canApprove = decisions.some((d) => d.decision === "Approve");

  return (
    <RecountDialog
      titleId="ap-plan-title"
      title={`Approve Plan • ${plan.count_number} • ${plan.plan_type}`}
      busy={busy}
      onClose={onClose}
      subtitle={`${plan.warehouse_code} • ${plan.warehouse_name} • ${scopeText(plan)}`}
      badges={
        <>
          <ApprovalBadge status={plan.approval_status} />
          <PlanStatusBadge status={plan.count_status} />
          {plan.can_decide ? <Flag text="Eligible" tone="green" /> : <Flag text="Not Eligible" tone="amber" />}
          <RiskFlags plan={plan} inline />
        </>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
            Close
          </button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className={btnBlue} onClick={() => void submit(decision)} disabled={!editable}>
              <Save size={16} /> {busy ? "Saving..." : "Save Decision"}
            </button>
            {canApprove && (
              <button type="button" className={btnRed} onClick={() => void submit("Approve")} disabled={!editable}>
                <BadgeCheck size={16} /> Approve
              </button>
            )}
          </div>
        </div>
      }
    >
      {detail.error && <ErrorBanner message={detail.error} onRetry={detail.reload} />}
      {!data && !detail.error && <div className="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
      {data && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
          <div className="min-w-0 space-y-5">
            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Plan Summary</h4>
              <div className="mt-3 space-y-2 text-sm">
                <SummaryRow label="Plan No" value={plan.count_number} />
                <SummaryRow label="Plan Type" value={`${plan.plan_type} • ${plan.count_mode}`} />
                <SummaryRow label="Warehouse" value={`${plan.warehouse_code} • ${plan.warehouse_name}`} />
                <SummaryRow label="Scope" value={<span className="break-all">{scopeText(plan)}</span>} />
                <SummaryRow label="Scheduled" value={formatDate(plan.plan_date)} />
                <SummaryRow label="SKU Count" value={plan.sku_count} />
                <SummaryRow label="Counted Lines" value={`${plan.counted_lines} / ${plan.line_count}`} />
                <SummaryRow label="Reconciled" value={plan.reconciled_by_name ? `${plan.reconciled_by_name} • ${formatDateTime(plan.reconciled_at)}` : "-"} />
                <SummaryRow label="Submitted" value={plan.submitted_by_name ? `${plan.submitted_by_name} • ${formatDateTime(plan.submitted_at)}` : "-"} />
              </div>
              <div className={cx(helperCls, "mt-3")}>Plan rules: {rulesText(plan)}</div>
            </div>

            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">KPI Snapshot</h4>
              <div className="mt-3 space-y-2 text-sm">
                <SummaryRow label="Variance Lines" value={hiddenNum(plan.variance_lines)} />
                <SummaryRow label="Pending Recon" value={plan.pending_recon_lines} />
                <SummaryRow label="Recount Required" value={plan.recount_required_lines} />
                <SummaryRow label="Recount Pending" value={hiddenNum(plan.recount_pending_lines)} />
                <SummaryRow label="High Impact Lines" value={hiddenNum(plan.high_impact_lines)} />
                <SummaryRow label="Threshold Lines" value={hiddenNum(plan.threshold_lines)} />
                <SummaryRow label="Net Variance Qty" value={netQty(plan)} />
                <SummaryRow label="Net Variance Value" value={netValue(plan)} />
                <SummaryRow label="Adjustment to post" value={adjustmentText(plan)} />
              </div>
              <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Eligibility:</span> {plan.can_decide ? "All checks passed. You can decide on this plan." : plan.decision_reason}
              </div>
            </div>

            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Approval Decision</h4>
              <div className="mt-3 space-y-3">
                {error && <ErrorBanner message={error} />}
                {!plan.can_decide && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    {plan.decision_reason}
                  </div>
                )}
                <div className="space-y-2 text-sm">
                  <SummaryRow label="Approval Status" value={plan.approval_status ? <ApprovalBadge status={plan.approval_status} bare /> : "-"} />
                  <SummaryRow label="Last Decision" value={plan.last_decision_by_name ? `${historyLabel(plan.last_decision || "")} • ${plan.last_decision_by_name}` : "-"} />
                </div>
                <div>
                  <span className={labelCls} id="ap-decision-label">Decision</span>
                  <div role="radiogroup" aria-labelledby="ap-decision-label" className="flex flex-wrap gap-1 rounded-xl border border-gray-200/80 bg-gray-50/80 p-1 dark:border-gray-800 dark:bg-white/[0.02]">
                    {decisions.map((d) => (
                      <button
                        key={d.decision}
                        type="button"
                        role="radio"
                        aria-checked={decision === d.decision}
                        className={cx(decision === d.decision ? segOnCls : segIdleCls, "flex-1")}
                        onClick={() => setDecision(d.decision)}
                        disabled={!editable}
                      >
                        {decisionLabel(d.decision)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={labelCls} htmlFor="ap-approver">Approver</label>
                  <input id="ap-approver" className={inputCls} value={`${me.name} • ${me.role}`} readOnly disabled />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ap-remarks">
                    Remarks{decision && decisions.find((d) => d.decision === decision)?.remarks_required ? " *" : ""}
                  </label>
                  <textarea
                    id="ap-remarks"
                    className={cx(inputCls, "min-h-[100px] resize-y")}
                    value={remarks}
                    maxLength={REMARKS_MAX}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Approval comments / hold reason / rejection reason..."
                    disabled={!editable}
                  />
                  <p className={cx(helperCls, "mt-1")}>Reject sends the plan back to In Progress for recount / reconciliation.</p>
                </div>
                {touched && problem && <p className={errorTextCls}>{problem}</p>}
              </div>
            </div>

            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Approval History</h4>
              <ol className="mt-3 space-y-3 text-sm">
                {data.history.map((h) => (
                  <li key={h.history_id} className="border-l-2 border-blue-light-300 pl-3 dark:border-blue-light-500/50">
                    <div className="font-semibold text-gray-800 dark:text-white/90">{historyLabel(h.action)}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {h.action_by_name || "-"} • {formatDateTime(h.action_at)}
                      {h.previous_status && h.new_status ? ` • ${h.previous_status} → ${h.new_status}` : ""}
                    </div>
                    {h.remarks && <div className="mt-0.5 break-words text-xs text-gray-700 dark:text-gray-300">{h.remarks}</div>}
                  </li>
                ))}
                {data.history.length === 0 && <li className={helperCls}>No approval history yet.</li>}
              </ol>
            </div>
          </div>

          <div className={cx(subCardCls, "min-w-0")}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Variance Lines (sorted by impact)</h4>
                <div className={cx(helperCls, "mt-1")}>
                  Review high value impact and threshold-exceeded lines first.
                  {data.lines_total > data.lines.length && ` Showing top ${data.lines.length} of ${data.lines_total}.`}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Flag text={`Total ${data.lines_total}`} tone="gray" />
                <Flag text={`High Impact ${hiddenNum(plan.high_impact_lines)}`} tone={Number(plan.high_impact_lines) > 0 ? "amber" : "gray"} />
                <Flag text={`Pending Recon ${plan.pending_recon_lines}`} tone={plan.pending_recon_lines > 0 ? "amber" : "gray"} />
              </div>
            </div>
            <div className={cx(tableWrapCls, "mt-4")}>
              <table className="w-full min-w-[760px] border-collapse text-[13px]">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {LINE_HEADS.map((h) => (
                      <th key={h} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", RIGHT.has(h) && "text-right")}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {data.lines.map((l) => {
                    const hide = !l.show_system_qty;
                    return (
                      <tr key={l.cycle_count_dtl_id} className={trCls}>
                        <td className="px-2 py-3">
                          <div className="whitespace-nowrap font-semibold">{l.item_code}</div>
                          <div className="max-w-[120px] truncate text-xs text-gray-500 dark:text-gray-400" title={l.item_name}>{l.item_name}</div>
                          {l.category && <div className="max-w-[120px] truncate text-xs text-gray-500 dark:text-gray-400">Category: {l.category}</div>}
                        </td>
                        <td className="px-2 py-3">
                          <div className="line-clamp-2 max-w-[110px] break-all text-xs font-semibold" title={l.bin_code}>BIN {l.bin_code}</div>
                          {l.batch_number && <div className="max-w-[130px] truncate text-xs text-gray-500 dark:text-gray-400">Batch {l.batch_number}</div>}
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{shown(l.system_qty, hide)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.final_qty ?? l.counted_qty)}</td>
                        <td className={cx("whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums", qtyTone(l.variance_qty))}>{signedQty(l.variance_qty, hide ? HIDDEN : "-")}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right">{hide ? HIDDEN : <PercentPill line={l} />}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{valueText(l)}</td>
                        <td className="px-2 py-3">
                          <QueueStatusBadge status={l.recount_status} />
                          <div className="mt-1 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">Round {l.recount_round} of {l.max_recount_rounds}</div>
                        </td>
                        <td className="px-2 py-3">
                          <ReconStatusBadge status={l.recon_status} />
                          <div className="mt-1 max-w-[120px] truncate text-xs text-gray-500 dark:text-gray-400" title={l.variance_reason_name || ""}>
                            {l.reconciliation_action || "—"}{l.variance_reason_name ? ` • ${l.variance_reason_name}` : ""}
                          </div>
                        </td>
                        <td className="px-2 py-3"><LineFlags line={l} /></td>
                      </tr>
                    );
                  })}
                  {data.lines.length === 0 && (
                    <tr>
                      <td colSpan={LINE_HEADS.length} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                        No variance lines for this plan.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </RecountDialog>
  );
}
