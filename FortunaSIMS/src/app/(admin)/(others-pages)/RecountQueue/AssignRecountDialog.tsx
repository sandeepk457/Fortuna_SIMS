"use client";

import { useMemo, useState } from "react";
import { TriangleAlert, UserCheck } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { QueueStatusBadge, SeverityBadge } from "@/components/cycle-count/StatusBadge";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  btnBlue,
  btnOutline,
  cx,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
  formatQty,
  helperCls,
  inputCls,
  labelCls,
  subCardCls,
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcRecountRow } from "@/types/cycleCount";
import { modeTone } from "../countexecution/TaskUi";
import { qtyTone, RecountDialog, rulesText, signedQty, SummaryRow } from "./RecountUi";

const NOTES_MAX = 500;
const HIDDEN = "Hidden";

type Props = { row: CcRecountRow; lineIds?: string[]; onClose: (message?: string) => void };

export default function AssignRecountDialog({ row, lineIds, onClose }: Props) {
  const detail = useCcQuery(`recount-plan-${row.row_id}`, (signal) => ccApi.recountPlan(row.row_id, signal));
  const data = detail.data?.data;
  const plan = data?.plan;
  const lines = useMemo(() => data?.lines || [], [data]);
  const counters = data?.counters || [];

  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [counterId, setCounterId] = useState<number | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(() => picked || new Set(lineIds || lines.filter((l) => l.due).map((l) => l.cycle_count_dtl_id)), [picked, lineIds, lines]);
  const chosen = lines.filter((l) => selected.has(l.cycle_count_dtl_id));
  const round = chosen[0]?.next_round ?? row.next_round;
  const counter = counters.find((c) => c.id === counterId) || null;
  const canSee = plan?.show_system_qty ?? row.show_system_qty;
  const canAssign = Boolean(plan?.can_recount) && chosen.length > 0 && counter !== null && !busy;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  const assign = async () => {
    if (!counter) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ccApi.createRecount(row.cycle_count_id, {
        line_ids: chosen.map((l) => l.cycle_count_dtl_id),
        assigned_user_id: counter.id,
        ...(dueDate ? { due_date: dueDate } : {}),
        ...(notes.trim() ? { remarks: notes.trim() } : {}),
      });
      onClose(result.message);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const heads = ["", "BIN", "SKU", "Item", "UOM", ...(canSee ? ["System Qty"] : []), "Counted Qty", ...(canSee ? ["Variance", "Var %", "Value"] : []), "Severity", "Counted By", "Round"];

  return (
    <RecountDialog
      titleId="rq-assign-title"
      title={`Recount Queue • ${row.count_number}`}
      busy={busy}
      onClose={() => onClose()}
      subtitle={
        <>
          Plan: <span className="font-semibold">{row.count_number}</span> • Task: <span className="font-semibold">New recount</span> • Warehouse: <span className="font-semibold">{row.warehouse_code}</span> ({row.warehouse_name})
        </>
      }
      badges={
        <>
          <span className="inline-flex rounded-full bg-blue-light-500 px-3 py-1 text-xs font-semibold text-white">{row.plan_type}</span>
          <QueueStatusBadge status={row.queue_status} />
          <SeverityBadge severity={row.severity} />
          <span className={cx("inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-current/15", modeTone(row.count_mode))}>{row.count_mode} Mode</span>
        </>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" className={btnOutline} onClick={() => onClose()} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnBlue} onClick={() => void assign()} disabled={!canAssign}>
            <UserCheck size={16} /> {busy ? "Assigning..." : "Assign"}
          </button>
        </div>
      }
    >
      {detail.error && <ErrorBanner message={detail.error} onRetry={detail.reload} />}
      {detail.loading && <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />}

      {plan && (
        <div className="space-y-5">
          {error && <ErrorBanner message={error} />}
          {!plan.can_recount && <ErrorBanner message={`No recount can be assigned now (plan ${plan.count_status}${plan.recount_enabled ? "" : ", recount off"}).`} />}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Queue Details</h4>
                <p className={cx(helperCls, "mt-1")}>Supervisor reviews the variance → assigns a recount to one counter.</p>
                <div className="mt-4 space-y-2 text-sm">
                  <SummaryRow label="Scope" value={`${row.scope_type}: ${row.scope_summary || "-"}`} />
                  <SummaryRow label="SKU Count" value={`${row.sku_count} (${row.line_count} line(s) due)`} />
                  <SummaryRow label="Variance Qty" value={signedQty(row.variance_qty, HIDDEN)} />
                  <SummaryRow label="Abs Variance" value={row.abs_variance === null ? HIDDEN : formatQty(row.abs_variance)} />
                  <SummaryRow label="Variance Value" value={row.variance_value === null ? HIDDEN : formatMoney(row.variance_value)} />
                  <SummaryRow label="Counter" value={row.first_counters.join(", ") || "-"} />
                  <SummaryRow label="Plan Date" value={formatDate(plan.plan_date)} />
                  <SummaryRow label="Last Activity" value={formatDateTime(row.last_activity)} />
                </div>
                <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Plan rules:</span> {rulesText(plan)}.
                  {!canSee && " Blind plan: you counted in it, so qty and variance stay hidden."}
                </div>
              </div>

              <div className={subCardCls}>
                <label htmlFor="rq-notes" className="text-sm font-semibold text-gray-800 dark:text-white/90">Supervisor Notes</label>
                <textarea
                  id="rq-notes"
                  className={cx(inputCls, "mt-3 min-h-[110px] resize-y")}
                  value={notes}
                  maxLength={NOTES_MAX}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Reason for recount, special instructions, evidence checks..."
                  disabled={busy}
                />
                <div className={cx(helperCls, "mt-1 text-right")}>{notes.length}/{NOTES_MAX}</div>
              </div>
            </div>

            <div className="space-y-4">
              <div className={subCardCls}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Assign Recount Team</h4>
                    <p className={helperCls}>One counter per recount. A different counter than the first count is recommended.</p>
                  </div>
                  <button type="button" className={btnOutline} onClick={() => setCounterId(null)} disabled={busy || counterId === null}>
                    Clear
                  </button>
                </div>

                <div className="mt-3">
                  <label className={labelCls} htmlFor="rq-due">Recount Due Date</label>
                  <input id="rq-due" type="date" className={inputCls} value={dueDate} min={plan.min_due_date} onChange={(event) => setDueDate(event.target.value)} disabled={busy} />
                  <div className={helperCls}>Optional; from {formatDate(plan.min_due_date)}.</div>
                </div>

                <div role="radiogroup" aria-label="Recount counter" className="custom-scrollbar mt-3 grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1">
                  {counters.map((c) => {
                    const on = c.id === counterId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={busy}
                        onClick={() => setCounterId(c.id)}
                        className={cx(
                          "flex min-h-14 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-[background-color,border-color,box-shadow] duration-200",
                          on
                            ? "border-transparent bg-blue-light-500! text-white shadow-[0_8px_18px_-10px_rgba(0,95,153,0.8)]"
                            : "border-gray-200 bg-white/70 hover:border-blue-light-300 hover:bg-blue-light-25 dark:border-gray-800 dark:bg-white/[0.02] dark:hover:bg-white/5"
                        )}
                      >
                        <span className="min-w-0">
                          <span className={cx("block truncate font-semibold", on ? "text-white" : "text-gray-900 dark:text-white/90")}>
                            {c.name}
                            {c.is_first_counter && " (first counter)"}
                          </span>
                          <span className={cx("block truncate text-xs", on ? "text-white/80" : "text-gray-500 dark:text-gray-400")}>
                            {c.employee_id || "-"} • {c.role}
                          </span>
                        </span>
                        <span className={cx("shrink-0 rounded-full px-3 py-1 text-xs font-semibold", on ? "bg-white/15 text-white" : "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200")}>
                          {on ? "Selected" : "Select"}
                        </span>
                      </button>
                    );
                  })}
                  {counters.length === 0 && <span className="text-sm text-gray-500 dark:text-gray-400">No active counters found.</span>}
                </div>

                <div className="mt-4 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.02]">
                  <div className="text-sm font-semibold text-gray-800 dark:text-white/90">Selected</div>
                  <div className="mt-2 text-sm">
                    {counter ? (
                      <span className="inline-flex rounded-full bg-blue-light-50 px-3 py-1 text-xs font-semibold text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300">{counter.name}</span>
                    ) : (
                      <span className="text-gray-500 dark:text-gray-400">No counter selected.</span>
                    )}
                  </div>
                  {counter?.is_first_counter && (
                    <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                      <TriangleAlert size={15} className="mt-0.5 shrink-0" /> {counter.name} did the first count. A different counter is recommended for recounts.
                    </div>
                  )}
                </div>
              </div>

              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Next Step</h4>
                <div className="mt-3 space-y-2 text-sm">
                  <SummaryRow label="Action Mode" value="Assign" />
                  <SummaryRow label="Queue Status (current)" value={row.queue_status} />
                  <SummaryRow label="Lines Selected" value={`${chosen.length} of ${lines.length}`} />
                  <SummaryRow label="Recount Round" value={`${round ?? "-"} of ${plan.max_recount_rounds}`} />
                  <SummaryRow label="Recount Due" value={formatDate(dueDate)} />
                </div>
                <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Flow:</span> Assign → In-Recount → Resolved → Closed at reconciliation.
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Counted Lines</h4>
              <span className={helperCls}>Due lines are ticked; add other counted lines on request. One round per recount.</span>
            </div>
            <div className={tableWrapCls}>
              <table className="w-full border-collapse text-sm">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {heads.map((head, i) => (
                      <th key={head || i} className={cx(thCls, "text-brand-500 dark:text-brand-300")}>{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {lines.map((l) => {
                    const on = selected.has(l.cycle_count_dtl_id);
                    const otherRound = !on && chosen.length > 0 && chosen[0].next_round !== l.next_round;
                    const locked = busy || !plan.can_recount || !l.selectable || otherRound;
                    return (
                      <tr key={l.cycle_count_dtl_id} className={cx(trCls, locked && !on && "opacity-60")}>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="size-4 cursor-pointer accent-blue-light-500 disabled:cursor-not-allowed"
                            checked={on}
                            disabled={locked && !on}
                            onChange={() => toggle(l.cycle_count_dtl_id)}
                            aria-label={`Recount ${l.bin_code} ${l.item_code}`}
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold">{l.bin_code}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{l.zone_name || "-"}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">
                          {l.item_code}
                          {l.due && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Due</span>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="max-w-[220px] truncate" title={l.item_name}>{l.item_name}</div>
                          {l.batch_number && <div className="text-xs text-gray-500 dark:text-gray-400">Batch {l.batch_number}</div>}
                        </td>
                        <td className="px-4 py-3">{l.uom || "-"}</td>
                        {canSee && <td className="px-4 py-3 tabular-nums">{formatQty(l.system_qty)}</td>}
                        <td className="px-4 py-3 tabular-nums">{l.counted_qty === null ? HIDDEN : formatQty(l.counted_qty)}</td>
                        {canSee && (
                          <>
                            <td className={cx("px-4 py-3 font-semibold tabular-nums", qtyTone(l.variance_qty))}>{signedQty(l.variance_qty, "-")}</td>
                            <td className="px-4 py-3 tabular-nums">{formatPercent(l.variance_percent)}</td>
                            <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatMoney(l.variance_value)}</td>
                          </>
                        )}
                        <td className="px-4 py-3">
                          <SeverityBadge severity={l.severity} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div>{l.counted_by_name || "-"}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{formatDateTime(l.counted_at)}</div>
                        </td>
                        <td className="px-4 py-3 tabular-nums">{l.next_round}</td>
                      </tr>
                    );
                  })}
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={heads.length} className="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">No counted lines.</td>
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
