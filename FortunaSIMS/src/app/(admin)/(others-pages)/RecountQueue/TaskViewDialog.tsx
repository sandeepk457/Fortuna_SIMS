"use client";

import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { QueueStatusBadge, SeverityBadge, TaskStatusBadge } from "@/components/cycle-count/StatusBadge";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnOutline, cx, formatDate, formatDateTime, formatMoney, formatPercent, formatQty, subCardCls, tableWrapCls, thCls, trCls } from "@/components/cycle-count/ui";
import { ccApi } from "@/lib/cycleCountApi";
import type { CcRecountRow } from "@/types/cycleCount";
import { modeTone } from "../countexecution/TaskUi";
import { qtyTone, RecountDialog, rulesText, signedQty, SummaryRow } from "./RecountUi";

type Props = { row: CcRecountRow; onClose: () => void };

export default function TaskViewDialog({ row, onClose }: Props) {
  const detail = useCcQuery(`recount-task-${row.row_id}`, (signal) => ccApi.recountTask(row.row_id, signal));
  const task = detail.data?.data.task;
  const lines = detail.data?.data.lines || [];
  const canSee = task?.show_system_qty ?? row.show_system_qty;
  const heads = ["BIN", "SKU", "Item", "UOM", ...(canSee ? ["System Qty"] : []), "Previous Qty", "Recount Qty", ...(canSee ? ["Variance", "Var %", "Value"] : []), "Severity", "First Counter", "Recounted By", "Status"];

  return (
    <RecountDialog
      titleId="rq-task-title"
      title={`Recount Task • ${row.task_number || "-"}`}
      onClose={onClose}
      subtitle={
        <>
          Plan: <span className="font-semibold">{row.count_number}</span> • Task: <span className="font-semibold">{row.task_number}</span> • Warehouse: <span className="font-semibold">{row.warehouse_code}</span> ({row.warehouse_name})
        </>
      }
      badges={
        <>
          <span className="inline-flex rounded-full bg-blue-light-500 px-3 py-1 text-xs font-semibold text-white">{row.plan_type}</span>
          <QueueStatusBadge status={task?.queue_status || row.queue_status} />
          <SeverityBadge severity={row.severity} />
          <span className={cx("inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-current/15", modeTone(row.count_mode))}>{row.count_mode} Mode</span>
          <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Recount round {row.recount_round}</span>
        </>
      }
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" className={btnOutline} onClick={onClose}>
            Close
          </button>
          <Link href={`/countexecution?search=${encodeURIComponent(row.task_number || row.count_number)}`} className={btnOutline}>
            <ClipboardList size={16} /> Open in Count Execution
          </Link>
        </div>
      }
    >
      {detail.error && <ErrorBanner message={detail.error} onRetry={detail.reload} />}
      {detail.loading && <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />}

      {task && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Task Details</h4>
              <div className="mt-4 space-y-2 text-sm">
                <SummaryRow label="Task Status" value={<TaskStatusBadge status={task.assignment_status} />} />
                <SummaryRow label="Assigned To" value={`${task.assignee_name}${task.assignee_employee_id ? ` (${task.assignee_employee_id})` : ""}`} />
                <SummaryRow label="Scope" value={`${task.assignment_type}: ${row.scope_summary || "-"}`} />
                <SummaryRow label="Recount Due" value={formatDate(task.due_date)} />
                <SummaryRow label="Assigned At" value={formatDateTime(task.assigned_at)} />
                <SummaryRow label="Started At" value={formatDateTime(task.started_at)} />
                <SummaryRow label="Completed At" value={formatDateTime(task.completed_at)} />
                <SummaryRow label="Plan Status" value={task.count_status} />
              </div>
            </div>
            <div className="space-y-4">
              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">Supervisor Notes</h4>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200">{task.remarks || "-"}</p>
                <h4 className="mt-4 text-sm font-semibold text-gray-800 dark:text-white/90">Counter Remarks</h4>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-gray-200">{task.counter_remarks || "-"}</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Plan rules:</span> {rulesText(task)}. Variance and severity are from the count that sent the lines to recount.
                {!canSee && " Blind plan: you counted in it, so qty and variance stay hidden."}
              </div>
            </div>
          </div>

          <div>
            <h4 className="mb-2 text-sm font-semibold text-gray-800 dark:text-white/90">Recount Lines</h4>
            <div className={tableWrapCls}>
              <table className="w-full border-collapse text-sm">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {heads.map((head) => (
                      <th key={head} className={cx(thCls, "text-brand-500 dark:text-brand-300")}>{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {lines.map((l) => (
                    <tr key={l.cycle_count_dtl_id} className={trCls}>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold">{l.bin_code}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{l.zone_name || "-"}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold">{l.item_code}</td>
                      <td className="px-4 py-3">
                        <div className="max-w-[220px] truncate" title={l.item_name}>{l.item_name}</div>
                        {l.batch_number && <div className="text-xs text-gray-500 dark:text-gray-400">Batch {l.batch_number}</div>}
                      </td>
                      <td className="px-4 py-3">{l.uom || "-"}</td>
                      {canSee && <td className="px-4 py-3 tabular-nums">{formatQty(l.system_qty)}</td>}
                      <td className="px-4 py-3 tabular-nums">{formatQty(l.previous_qty)}</td>
                      <td className="px-4 py-3 font-semibold tabular-nums">{formatQty(l.recount_qty)}</td>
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
                      <td className="whitespace-nowrap px-4 py-3">{l.first_counter_name || "-"}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div>{l.recount_by_name || "-"}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{formatDateTime(l.recount_at)}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{l.count_status}</td>
                    </tr>
                  ))}
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={heads.length} className="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">No lines.</td>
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
