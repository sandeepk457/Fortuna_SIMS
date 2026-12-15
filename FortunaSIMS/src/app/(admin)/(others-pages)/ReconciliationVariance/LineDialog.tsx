"use client";

import { useState } from "react";
import { RefreshCcw, Save } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { PlanStatusBadge, QueueStatusBadge, SeverityBadge } from "@/components/cycle-count/StatusBadge";
import { btnBlue, btnOutline, cx, errorTextCls, formatDate, formatDateTime, formatMoney, formatPercent, formatQty, helperCls, inputCls, labelCls, subCardCls } from "@/components/cycle-count/ui";
import type { CcReconLine, CcReconOptions } from "@/types/cycleCount";
import { RecountDialog, rulesText, signedQty, SummaryRow } from "../RecountQueue/RecountUi";
import { blockText, type Draft, draftError, HIDDEN, LineFlags, ReconStatusBadge, sameDraft, initialDraft } from "./ReconUi";

type Props = {
  line: CcReconLine;
  start: Draft;
  actions: string[];
  reasons: CcReconOptions["reason_codes"];
  canRequest: boolean;
  requesting: boolean;
  onRequest: () => void;
  onSave: (draft: Draft) => Promise<string | null>;
  onClose: () => void;
};

const REMARKS_MAX = 500;

export default function LineDialog({ line, start, actions, reasons, canRequest, requesting, onRequest, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<Draft>(start);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editable = line.can_decide && !busy;
  const dirty = !sameDraft(draft, initialDraft(line));
  const problem = draftError(line, draft);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const shown = (value: number | null) => (line.show_system_qty ? formatQty(value) : HIDDEN);

  const save = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const message = await onSave(draft);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  return (
    <RecountDialog
      titleId="rv-line-title"
      title={`View • ${line.count_number} • ${line.item_code}`}
      busy={busy}
      onClose={onClose}
      subtitle={
        <>
          {line.warehouse_code} • {line.warehouse_name} • BIN {line.bin_code}
          {line.zone_name ? ` • ${line.zone_name}` : ""}
        </>
      }
      badges={
        <>
          <PlanStatusBadge status={line.plan_status} />
          <LineFlags line={line} />
          <QueueStatusBadge status={line.recount_status} />
          <ReconStatusBadge status={line.recon_status} />
        </>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
            Close
          </button>
          <div className="flex flex-col gap-2 sm:flex-row">
            {canRequest && (
              <button type="button" className={btnOutline} onClick={onRequest} disabled={busy || requesting}>
                <RefreshCcw size={16} /> {requesting ? "Opening..." : "Request Recount"}
              </button>
            )}
            {line.can_decide && (
              <button type="button" className={btnBlue} onClick={() => void save()} disabled={busy || !dirty}>
                <Save size={16} /> {busy ? "Saving..." : "Save"}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {error && <ErrorBanner message={error} />}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className={subCardCls}>
            <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Variance Details</h4>
            <div className="mt-3 space-y-2 text-sm">
              <SummaryRow label="Plan" value={`${line.count_number} • ${line.plan_type} • ${line.count_mode}`} />
              <SummaryRow label="Category" value={line.category || "-"} />
              <SummaryRow label="Item" value={`${line.item_code} • ${line.item_name}`} />
              <SummaryRow label="Batch" value={line.batch_number || "-"} />
              <SummaryRow label="UOM" value={line.uom || "-"} />
              <SummaryRow label="Unit Cost" value={line.show_system_qty ? formatMoney(line.unit_cost) : HIDDEN} />
              <SummaryRow label="System Qty" value={shown(line.system_qty)} />
              <SummaryRow label="Counted Qty" value={formatQty(line.counted_qty)} />
              <SummaryRow label="Variance Qty" value={signedQty(line.variance_qty, line.show_system_qty ? "-" : HIDDEN)} />
              <SummaryRow label="Variance %" value={line.show_system_qty ? `${formatPercent(line.variance_percent)}%` : HIDDEN} />
              <SummaryRow label="Variance Value" value={line.show_system_qty ? formatMoney(line.variance_value) : HIDDEN} />
              <SummaryRow label="Severity" value={line.severity ? <SeverityBadge severity={line.severity} /> : "-"} />
              <SummaryRow label="Counted By" value={`${line.counted_by_name || "-"} • ${formatDateTime(line.counted_at)}`} />
            </div>
            <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
              <span className="font-semibold">Plan rules:</span> {rulesText(line)}. Over the tolerance → recount (while rounds are left); system 0 with stock found needs a reason.
            </div>
          </div>

          <div className="space-y-4">
            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Reconciliation</h4>
              <p className={cx(helperCls, "mt-1")}>Supervisor decides Accept / Adjust / Reject after any recount is done.</p>
              {!line.can_decide && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                  {blockText(line)}
                  {line.decision_block === "recount_due" && " — send it for recount first."}
                </div>
              )}
              <div className="mt-4 space-y-3">
                <div>
                  <label className={labelCls} htmlFor="rv-dlg-action">Action</label>
                  <select id="rv-dlg-action" className={inputCls} value={draft.action} onChange={(e) => set({ action: e.target.value })} disabled={!editable}>
                    <option value="">Select</option>
                    {actions.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
                {draft.action === "Adjust" && (
                  <div>
                    <label className={labelCls} htmlFor="rv-dlg-final">Final Count</label>
                    <input id="rv-dlg-final" type="number" min={0} step="any" inputMode="decimal" className={inputCls} value={draft.finalQty} onChange={(e) => set({ finalQty: e.target.value })} disabled={!editable} />
                  </div>
                )}
                <div>
                  <label className={labelCls} htmlFor="rv-dlg-reason">Variance Reason</label>
                  <select id="rv-dlg-reason" className={inputCls} value={draft.reason} onChange={(e) => set({ reason: e.target.value })} disabled={!editable}>
                    <option value="">Select reason</option>
                    {reasons.map((r) => (
                      <option key={r.reason_code} value={r.reason_code}>{r.reason_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="rv-dlg-remarks">Remarks</label>
                  <textarea id="rv-dlg-remarks" className={cx(inputCls, "min-h-[90px] resize-y")} value={draft.remarks} maxLength={REMARKS_MAX} onChange={(e) => set({ remarks: e.target.value })} placeholder="Reason / notes for audit trail..." disabled={!editable} />
                </div>
                {touched && problem && <p className={errorTextCls}>{problem}</p>}
                <div className="space-y-2 text-sm">
                  <SummaryRow label="Final Qty" value={line.show_system_qty ? formatQty(line.final_qty) : HIDDEN} />
                  <SummaryRow label="Reconciled By" value={line.reconciled_by_name ? `${line.reconciled_by_name} • ${formatDateTime(line.reconciled_at)}` : "-"} />
                </div>
              </div>
            </div>

            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Recount Status</h4>
              <div className="mt-3 space-y-2 text-sm">
                <SummaryRow label="Status" value={<QueueStatusBadge status={line.recount_status} />} />
                <SummaryRow label="Round" value={`${line.recount_round} of ${line.max_recount_rounds}`} />
                <SummaryRow label="Task" value={line.recount_task_number ? `${line.recount_task_number} • ${line.recount_task_status || "-"}` : "-"} />
                <SummaryRow label="Assignee" value={line.recount_assignee_name || "-"} />
                <SummaryRow label="Due" value={formatDate(line.recount_due_date)} />
                <SummaryRow label="Previous → Recount" value={line.recount_round > 0 ? `${formatQty(line.previous_qty)} → ${formatQty(line.recount_qty)}` : "-"} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </RecountDialog>
  );
}
