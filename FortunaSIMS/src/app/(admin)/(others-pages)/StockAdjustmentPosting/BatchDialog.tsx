"use client";

import { useState } from "react";
import { Download, Undo2 } from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnBlue, btnOutline, btnRed, cx, formatDateTime, formatMoney, formatQty, helperCls, subCardCls, tableWrapCls, thCls, trCls } from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import { qtyTone, RecountDialog, signedQty, SummaryRow } from "../RecountQueue/RecountUi";
import { Flag } from "../ReconciliationVariance/ReconUi";
import { BatchLink, batchStatus, PostStatusBadge } from "./PostingUi";

type Props = {
  batchId: string;
  onOpenBatch: (id: string) => void;
  onReversed: (message: string) => void;
  onClose: () => void;
};

const HEADS = ["Item", "Scope", "Type", "Qty", "Before → After", "Unit Cost", "Line Value", "Reference"];
const RIGHT = new Set(["Qty", "Before → After", "Unit Cost", "Line Value"]);

export default function BatchDialog({ batchId, onOpenBatch, onReversed, onClose }: Props) {
  const detail = useCcQuery(`post-batch-${batchId}`, (signal) => ccApi.postingBatch(batchId, signal));
  const data = detail.data?.data;
  const b = data?.batch;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reverse = async (remarks: string) => {
    if (!b) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ccApi.reverseBatch(b.batch_id, remarks);
      setConfirm(false);
      onReversed(result.message);
      detail.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const exportBatch = () => {
    if (!data || !b) return;
    downloadCsv(
      `adjustment-batch-${b.batch_no}`,
      ["Batch No", "Batch Type", "Plan No", "Warehouse", "Posted By", "Posted At", "Item Code", "Item", "UOM", "Batch", "Scope", "Type", "Qty", "Before Qty", "After Qty", "Unit Cost", "Line Value", "Reference", "Remarks"],
      data.lines.map((l) => [
        b.batch_no, b.batch_type, b.plan_no, `${b.warehouse_code} • ${b.warehouse_name}`, b.posted_by_name || "", b.posted_at, l.item_code, l.item_name, l.uom || "", l.batch_number || "",
        l.scope_ref, l.adjustment_type, l.adjustment_qty, l.before_qty, l.after_qty, l.unit_cost, l.line_value, l.reference, l.remarks || "",
      ])
    );
  };

  return (
    <>
      <RecountDialog
        titleId="post-batch-title"
        title={`Batch Preview • ${b?.batch_no || "..."}`}
        busy={busy}
        onClose={onClose}
        subtitle={b ? `${b.plan_no} • ${b.warehouse_code} • ${b.warehouse_name} • ${formatDateTime(b.posted_at)}` : undefined}
        badges={
          b && (
            <>
              <PostStatusBadge status={batchStatus(b)} />
              <Flag text={`Lines: ${b.line_count}`} tone="blue" />
              <Flag text={`Net Qty: ${signedQty(b.net_qty, "-")}`} tone="gray" />
              <Flag text={`Net Value: ${formatMoney(b.net_value)}`} tone="gray" />
            </>
          )
        }
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
              Close
            </button>
            <div className="flex flex-col gap-2 sm:flex-row">
              {b?.can_reverse && (
                <button type="button" className={btnRed} onClick={() => { setError(null); setConfirm(true); }} disabled={busy}>
                  <Undo2 size={16} /> Reverse batch
                </button>
              )}
              <button type="button" className={btnBlue} onClick={exportBatch} disabled={!data}>
                <Download size={16} /> Export Batch
              </button>
            </div>
          </div>
        }
      >
        {detail.error && <ErrorBanner message={detail.error} onRetry={detail.reload} />}
        {!data && !detail.error && <div className="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
        {data && b && (
          <>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Header</h4>
                <div className="mt-3 space-y-2 text-sm">
                  <SummaryRow label="Batch No" value={b.batch_no} />
                  <SummaryRow label="Batch Type" value={b.batch_type === "REVERSAL" ? "Reversal" : "Posting"} />
                  <SummaryRow label="Plan No" value={b.plan_no} />
                  <SummaryRow label="Warehouse" value={`${b.warehouse_code} • ${b.warehouse_name}`} />
                  <SummaryRow label="Posted By" value={b.posted_by_name || "-"} />
                  <SummaryRow label="Posted At" value={formatDateTime(b.posted_at)} />
                  <SummaryRow label="Remarks" value={b.remarks || "-"} />
                  {b.reverses_batch_id && b.reverses_batch_no && (
                    <SummaryRow label="Reverses" value={<BatchLink no={b.reverses_batch_no} onOpen={() => onOpenBatch(b.reverses_batch_id as string)} />} />
                  )}
                  {b.reversed_by_batch_id && b.reversed_by_batch_no && (
                    <SummaryRow label="Reversed By" value={<span><BatchLink no={b.reversed_by_batch_no} onOpen={() => onOpenBatch(b.reversed_by_batch_id as string)} /> • {formatDateTime(b.reversed_at)}</span>} />
                  )}
                </div>
              </div>

              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Totals</h4>
                <div className="mt-3 space-y-2 text-sm">
                  <SummaryRow label="Total Lines" value={b.line_count} />
                  <SummaryRow label="Qty In" value={formatQty(b.qty_in)} />
                  <SummaryRow label="Qty Out" value={formatQty(b.qty_out)} />
                  <SummaryRow label="Net Qty" value={<span className={qtyTone(b.net_qty)}>{signedQty(b.net_qty, "-")}</span>} />
                  <SummaryRow label="Net Value" value={formatMoney(b.net_value)} />
                </div>
                <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Note:</span> Line value is signed (OUT negative), so totals reflect real impact.
                </div>
                {!b.can_reverse && b.reverse_reason && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    <span className="font-semibold">Reversal:</span> {b.reverse_reason}
                  </div>
                )}
              </div>
            </div>

            <div className={cx(tableWrapCls, "mt-5")}>
              <table className="w-full min-w-190 border-collapse text-[13px]">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {HEADS.map((h) => (
                      <th key={h} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", RIGHT.has(h) && "text-right")}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {data.lines.map((l) => (
                    <tr key={l.inventory_transaction_id} className={trCls}>
                      <td className="px-2 py-3">
                        <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.item_code}</div>
                        <div className="max-w-40 truncate text-xs text-gray-500 dark:text-gray-400" title={l.item_name}>{l.item_name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{l.uom || "-"}{l.batch_number ? ` • Batch ${l.batch_number}` : ""}</div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="line-clamp-2 max-w-50 break-all text-xs" title={l.scope_ref}>{l.scope_ref}</div>
                      </td>
                      <td className="px-2 py-3">
                        <Flag text={l.adjustment_type} tone={l.adjustment_type === "IN" ? "green" : "red"} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.adjustment_qty)}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{formatQty(l.before_qty)} → {formatQty(l.after_qty)}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{formatMoney(l.unit_cost)}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatMoney(l.line_value)}</td>
                      <td className="px-2 py-3">
                        <div className="font-semibold text-gray-800 dark:text-white/90">{l.reference}</div>
                        {l.remarks && <div className="line-clamp-2 max-w-50 text-xs text-gray-500 dark:text-gray-400" title={l.remarks}>{l.remarks}</div>}
                      </td>
                    </tr>
                  ))}
                  {data.lines.length === 0 && (
                    <tr>
                      <td colSpan={HEADS.length} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                        No line items.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className={cx(helperCls, "mt-2")}>Each line is one stock adjustment in the inventory ledger (COUNT_ADJUSTMENT).</p>
          </>
        )}
      </RecountDialog>

      <ConfirmDialog
        open={confirm}
        title={`Reverse batch ${b?.batch_no || ""}`}
        message="Creates the opposite stock adjustments under a new batch number. Bin stock goes back by the batch quantities. The plan stays Posted and the batch can be reversed only once."
        confirmLabel="Reverse batch"
        tone="red"
        remarks={{ label: "Remarks", required: true, placeholder: "Why is this posting reversed?" }}
        busy={busy}
        error={error}
        onConfirm={(remarks) => void reverse(remarks)}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}
