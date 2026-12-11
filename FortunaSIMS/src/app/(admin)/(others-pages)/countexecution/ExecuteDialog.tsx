"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CirclePause, Eye, PackagePlus, Save, ScanBarcode, Send } from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { TaskStatusBadge } from "@/components/cycle-count/StatusBadge";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  brandBarCls,
  btnBlue,
  btnOutline,
  btnRed,
  cx,
  formatDate,
  formatQty,
  helperCls,
  inputCls,
  labelCls,
  subCardCls,
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllTaskLines } from "@/lib/cycleCountApi";
import type { CcCountEntry, CcTaskLine } from "@/types/cycleCount";
import { modeTone, ProgressBar } from "./TaskUi";
import FoundItemForm from "./FoundItemForm";

const QTY_PATTERN = /^\d{0,9}(\.\d{0,3})?$/;
const SCAN_METHOD = "Barcode";
const MANUAL_METHOD = "Manual";

type Busy = "" | "save" | "pause" | "submit";

type Props = {
  taskId: string;
  countMethods: string[];
  onClose: (message?: string) => void;
  notify: (tone: "success" | "error", text: string) => void;
};

function SummaryRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-600 dark:text-gray-400">{label}</span>
      <span className="min-w-0 break-words text-right font-semibold text-gray-900 dark:text-white/90">{value}</span>
    </div>
  );
}

const savedText = (line: CcTaskLine) => (line.counted_qty === null ? "" : String(line.counted_qty));
const isQty = (value: string) => value !== "" && value !== "." && Number.isFinite(Number(value));
const matches = (line: CcTaskLine, q: string) =>
  [line.bin_code, line.item_code, line.item_name, line.barcode].some((v) => (v || "").toLowerCase().includes(q));

export default function ExecuteDialog({ taskId, countMethods, onClose, notify }: Props) {
  const data = useCcQuery(`exec-task|${taskId}`, async (signal) => {
    const [detail, lines] = await Promise.all([ccApi.task(taskId, signal), fetchAllTaskLines(taskId, signal)]);
    return { detail: detail.data, ...lines };
  });
  const loaded = data.data || data.lastData;

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<Record<string, string>>({});
  const [scanned, setScanned] = useState<Set<string>>(new Set());
  const [lineSearch, setLineSearch] = useState("");
  const [scan, setScan] = useState("");
  const [scanMiss, setScanMiss] = useState("");
  const [remarks, setRemarks] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [foundOpen, setFoundOpen] = useState(false);

  const close = (message?: string) => {
    if (!busy) onClose(message);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmOpen && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "unset";
    };
  }, [confirmOpen, busy, onClose]);

  const lines = useMemo(() => loaded?.lines || [], [loaded]);
  const task = loaded ? { ...loaded.detail, ...(loaded.state || {}) } : null;
  const canSee = Boolean(loaded?.canSee);
  const editable = Boolean(task?.can_edit);
  const valueOf = (line: CcTaskLine) => drafts[line.cycle_count_dtl_id] ?? savedText(line);

  const filteredLines = useMemo(() => {
    const q = lineSearch.trim().toLowerCase();
    return q ? lines.filter((line) => matches(line, q)) : lines;
  }, [lines, lineSearch]);

  const counted = lines.filter((line) => isQty(valueOf(line))).length;
  const pending = lines.length - counted;
  const progress = lines.length ? Math.round((counted * 100) / lines.length) : task?.progress_pct || 0;
  const savedRemarks = task?.counter_remarks || "";
  const remarksText = remarks ?? savedRemarks;
  const entries: CcCountEntry[] = lines
    .filter((line) => {
      const value = drafts[line.cycle_count_dtl_id];
      return value !== undefined && isQty(value) && Number(value) !== line.counted_qty;
    })
    .map((line) => ({
      line_id: line.cycle_count_dtl_id,
      counted_qty: Number(drafts[line.cycle_count_dtl_id]),
      count_method: methods[line.cycle_count_dtl_id] || MANUAL_METHOD,
    }));
  const remarksDirty = remarksText.trim() !== savedRemarks;
  const dirty = entries.length > 0 || remarksDirty;

  const changeQty = (line: CcTaskLine, value: string) => {
    if (!QTY_PATTERN.test(value)) return;
    const id = line.cycle_count_dtl_id;
    setDrafts((prev) => ({ ...prev, [id]: value }));
    setMethods((prev) => ({ ...prev, [id]: scanned.has(id) ? SCAN_METHOD : MANUAL_METHOD }));
  };

  const runScan = () => {
    const q = scan.trim().toLowerCase();
    if (!q) return;
    const hit = lines.filter((line) => matches(line, q));
    setLineSearch(scan.trim());
    setScanned(new Set(hit.map((line) => line.cycle_count_dtl_id)));
    setScanMiss(hit.length ? "" : `No line matches "${scan.trim()}".`);
    if (hit.length && editable) {
      window.setTimeout(() => document.getElementById(`ce-qty-${hit[0].cycle_count_dtl_id}`)?.focus(), 0);
    }
  };

  const clearSearch = () => {
    setLineSearch("");
    setScan("");
    setScanMiss("");
    setScanned(new Set());
  };

  const afterSave = () => {
    setDrafts({});
    setMethods({});
    setRemarks(null);
    data.reload();
  };

  const saveCounts = async () => {
    const result = await ccApi.saveCounts(taskId, { lines: entries, counter_remarks: remarksText.trim() || null });
    afterSave();
    return result.message;
  };

  const run = async (kind: Exclude<Busy, "">) => {
    setBusy(kind);
    setActionError(null);
    try {
      if (kind === "save") {
        notify("success", await saveCounts());
        return;
      }
      if (entries.length) await saveCounts();
      const result = kind === "pause" ? await ccApi.pauseTask(taskId, remarksText.trim() || null) : await ccApi.submitTask(taskId, remarksText.trim() || null);
      setConfirmOpen(false);
      setBusy("");
      onClose(result.message);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy("");
    }
  };

  const readOnlyReason = !task
    ? ""
    : !task.is_owner
      ? `This task is assigned to ${task.assignee_name}. You can view it only.`
      : `This task is ${task.display_status}; its counts can no longer be changed.`;
  const isBinTask = task?.assignment_type !== "ITEM";
  const heads = ["BIN", "SKU", "Item", "UOM", ...(canSee ? ["System Qty"] : []), "Counted Qty", ...(canSee ? ["Variance"] : [])];

  return (
    <div className="fixed inset-0 z-99999 bg-gray-900/50">
      <div className="h-full w-full overflow-y-auto">
        <div className="flex min-h-full w-full items-start justify-center sm:items-center sm:px-6 sm:py-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ce-exec-title"
            className="flex h-dvh w-full max-w-6xl animate-[fortunaFadeIn_200ms_ease-out] flex-col bg-white shadow-[0_32px_80px_-28px_rgba(0,95,153,0.55)] ring-1 ring-black/5 sm:h-[min(92dvh,64rem)] sm:rounded-2xl dark:bg-gray-900 dark:ring-white/10"
          >
            <div className={cx(brandBarCls, "flex items-start justify-between gap-3 border-b border-gray-200 bg-linear-to-b from-blue-light-25 to-white px-4 pb-4 pt-5 sm:rounded-t-2xl sm:px-5 dark:border-gray-800 dark:from-white/[0.04] dark:to-transparent")}>
              <div className="min-w-0">
                <h3 id="ce-exec-title" className="truncate text-lg font-semibold text-gray-800 dark:text-white">
                  {editable || !task ? "Execute Task" : "View Task"} • {task?.task_number || "..."}
                </h3>
                {task && (
                  <>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Plan: <span className="font-semibold">{task.count_number}</span> • {task.plan_type} • Warehouse: <span className="font-semibold">{task.warehouse_code}</span> • {task.warehouse_name}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className={cx("inline-flex rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-current/15", modeTone(task.count_mode))}>{task.count_mode} Mode</span>
                      <TaskStatusBadge status={task.display_status} />
                      <span className="inline-flex max-w-full truncate rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 dark:bg-white/10 dark:text-gray-200">
                        Scope: {task.assignment_type} • {task.scope_summary || "-"}
                      </span>
                      {task.recount_round > 0 && (
                        <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Recount round {task.recount_round}</span>
                      )}
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => close()}
                disabled={Boolean(busy)}
                className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-300 dark:hover:bg-white/5"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
              {!task ? (
                data.error ? (
                  <ErrorBanner message={data.error} onRetry={data.reload} />
                ) : (
                  <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />
                )
              ) : (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
                  <div className="min-w-0 space-y-4">
                    {data.error && <ErrorBanner message={data.error} onRetry={data.reload} />}
                    {!editable && (
                      <div className="flex items-start gap-2 rounded-xl border border-blue-light-200 bg-blue-light-25 px-4 py-3 text-sm text-blue-light-800 dark:border-blue-light-500/30 dark:bg-blue-light-500/10 dark:text-blue-light-200">
                        <Eye size={16} className="mt-0.5 shrink-0" /> <span>Read-only. {readOnlyReason}</span>
                      </div>
                    )}

                    <div className={subCardCls}>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                        <div className="w-full">
                          <label className={labelCls} htmlFor="ce-line-search">Search Lines</label>
                          <input id="ce-line-search" className={inputCls} placeholder="Search BIN / SKU / Name" value={lineSearch} onChange={(event) => setLineSearch(event.target.value)} />
                        </div>
                        <div className="flex shrink-0 gap-2 whitespace-nowrap max-sm:[&>*]:flex-1">
                          <button type="button" className={btnOutline} onClick={clearSearch}>
                            Clear
                          </button>
                          {task.can_add_found && (
                            <button type="button" className={btnOutline} onClick={() => setFoundOpen((open) => !open)} aria-expanded={foundOpen}>
                              <PackagePlus size={16} /> Add found item
                            </button>
                          )}
                        </div>
                      </div>
                      <p className={cx(helperCls, "mt-1")}>
                        {canSee
                          ? `${task.count_mode} mode: system qty visible for fast validation.`
                          : "Blind mode: system qty and variance are hidden from the counter."}
                      </p>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className={labelCls} htmlFor="ce-scan">
                            {isBinTask ? "Scan / Enter BIN to jump quickly" : "Scan / Enter SKU to jump quickly"}
                          </label>
                          <div className="relative">
                            <ScanBarcode size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input
                              id="ce-scan"
                              className={cx(inputCls, "pl-9")}
                              placeholder={isBinTask ? `e.g., ${lines[0]?.bin_code || "bin code"}` : `e.g., ${lines[0]?.item_code || "SKU"}`}
                              value={scan}
                              onChange={(event) => setScan(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key !== "Enter") return;
                                event.preventDefault();
                                runScan();
                              }}
                            />
                          </div>
                          {scanMiss ? (
                            <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">{scanMiss}</p>
                          ) : (
                            <p className={cx(helperCls, "mt-1")}>Press Enter to filter lines. A qty entered on a scanned line is saved as {SCAN_METHOD}.</p>
                          )}
                        </div>
                        <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                          <div className="text-sm font-semibold text-gray-800 dark:text-white">Progress</div>
                          <div className="mt-2">
                            <ProgressBar value={progress} wide />
                          </div>
                          <div className={cx(helperCls, "mt-2")}>
                            Counted lines: <span className="font-semibold">{counted}</span> / {lines.length}
                          </div>
                        </div>
                      </div>
                    </div>

                    {foundOpen && task.can_add_found && (
                      <FoundItemForm
                        task={task}
                        countMethods={countMethods}
                        onCancel={() => setFoundOpen(false)}
                        onAdded={(message) => {
                          setFoundOpen(false);
                          notify("success", message);
                          data.reload();
                        }}
                      />
                    )}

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
                          {filteredLines.map((line) => {
                            const id = line.cycle_count_dtl_id;
                            const value = valueOf(line);
                            const changed = drafts[id] !== undefined && drafts[id] !== savedText(line);
                            const variance = !isQty(value) ? null : changed ? Number(value) - (line.system_qty || 0) : line.variance_qty;
                            return (
                              <tr key={id} className={cx(trCls, scanned.has(id) && "bg-blue-light-500/[0.08]")}>
                                <td className="min-w-[140px] max-w-[240px] px-4 py-3 font-semibold text-gray-800 [overflow-wrap:anywhere] dark:text-white/90">
                                  {line.bin_code}
                                  {line.zone_name && <div className="text-xs font-normal text-gray-500 dark:text-gray-400">{[line.zone_name, line.rack_name].filter(Boolean).join(" • ")}</div>}
                                </td>
                                <td className="whitespace-nowrap px-4 py-3">
                                  <div className="font-semibold">{line.item_code}</div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400">
                                    {[line.barcode, line.batch_number && `Batch ${line.batch_number}`].filter(Boolean).join(" • ") || "-"}
                                  </div>
                                  {line.is_found_item && <div className="text-xs font-semibold text-blue-light-600 dark:text-blue-light-300">Found item</div>}
                                </td>
                                <td className="min-w-[160px] px-4 py-3">{line.item_name}</td>
                                <td className="whitespace-nowrap px-4 py-3">{line.uom || "-"}</td>
                                {canSee && <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{formatQty(line.system_qty)}</td>}
                                <td className="min-w-[150px] px-4 py-3">
                                  {editable ? (
                                    <>
                                      <input
                                        id={`ce-qty-${id}`}
                                        aria-label={`Counted qty ${line.bin_code} ${line.item_code}`}
                                        className={cx(inputCls, "max-w-[160px]", isQty(value) && "border-blue-light-400", changed && !isQty(value) && "border-red-400")}
                                        inputMode="decimal"
                                        placeholder="Enter qty"
                                        value={value}
                                        onChange={(event) => changeQty(line, event.target.value.trim())}
                                      />
                                      <div className={cx(helperCls, "mt-1")}>
                                        {changed
                                          ? isQty(value)
                                            ? `Not saved yet (${methods[id] || MANUAL_METHOD})`
                                            : "Enter a qty (0 for empty)"
                                          : isQty(value)
                                            ? `Saved (${line.count_method || MANUAL_METHOD})`
                                            : "Pending"}
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div className="font-semibold tabular-nums">{line.counted_qty === null ? "-" : formatQty(line.counted_qty)}</div>
                                      <div className={cx(helperCls, "mt-1")}>{line.counted_qty === null ? "Pending" : line.count_method || MANUAL_METHOD}</div>
                                    </>
                                  )}
                                </td>
                                {canSee && (
                                  <td className="whitespace-nowrap px-4 py-3">
                                    {variance === null ? (
                                      <span className="text-gray-400">-</span>
                                    ) : (
                                      <span
                                        className={cx(
                                          "font-semibold tabular-nums",
                                          variance === 0 ? "text-gray-700 dark:text-gray-200" : variance > 0 ? "text-green-700 dark:text-green-400" : "text-rose-700 dark:text-rose-400"
                                        )}
                                      >
                                        {formatQty(variance)}
                                      </span>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })}

                          {filteredLines.length === 0 && (
                            <tr>
                              <td colSpan={heads.length} className="px-4 py-10 text-center text-gray-500 dark:text-gray-400">
                                {lines.length ? "No lines found for current search." : "This task has no count lines."}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-xs text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                      <span className="font-semibold">Rule:</span> In Blind mode the counter does not see the system qty or variance. After Submit, the supervisor reviews the variance in Reconciliation.
                    </div>
                  </div>

                  <div className="min-w-0 space-y-4">
                    <div className={subCardCls}>
                      <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Task Summary</h4>
                      <div className="mt-3 space-y-2 text-sm">
                        <SummaryRow label="Task ID" value={task.task_number || "-"} />
                        <SummaryRow label="Plan No" value={task.count_number} />
                        <SummaryRow label="Type" value={task.plan_type} />
                        <SummaryRow label="Mode" value={task.count_mode} />
                        <SummaryRow label="Warehouse" value={`${task.warehouse_code} • ${task.warehouse_name}`} />
                        <SummaryRow label="Assignee" value={`${task.assignee_name}${task.assignee_employee_id ? ` • ${task.assignee_employee_id}` : ""}`} />
                        <SummaryRow label="Assigned by" value={task.assigned_by_name || "-"} />
                        <SummaryRow label="Targets" value={`${task.target_count} ${task.assignment_type === "ITEM" ? "item(s)" : "bin(s)"}`} />
                        <SummaryRow label="Due Date" value={formatDate(task.due_date)} />
                        <SummaryRow label="Status" value={task.display_status} />
                        <SummaryRow label="Progress" value={`${task.progress_pct}%`} />
                      </div>
                      {task.remarks && <p className={cx(helperCls, "mt-3")}>Assignment note: {task.remarks}</p>}
                      <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                        <span className="font-semibold">Next:</span> Submit → Supervisor verifies → Reconciliation & Variance.
                      </div>
                    </div>

                    <div className={subCardCls}>
                      <label htmlFor="ce-remarks" className="text-sm font-semibold text-gray-800 dark:text-white">Counter Remarks (Optional)</label>
                      <textarea
                        id="ce-remarks"
                        className={cx(inputCls, "mt-2 min-h-[110px] resize-y")}
                        placeholder={editable ? "Notes for supervisor (damaged stock, bin label mismatch, etc.)" : "No remarks."}
                        value={remarksText}
                        maxLength={500}
                        readOnly={!editable}
                        onChange={(event) => setRemarks(event.target.value)}
                      />
                      <div className={cx(helperCls, "mt-2")}>{editable ? "Saved with Save Draft, Pause and Submit." : "Read-only."}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 bg-gray-50/80 px-4 py-3 sm:rounded-b-2xl sm:px-5 sm:py-4 dark:border-gray-800 dark:bg-white/[0.02]">
              {actionError && !confirmOpen && (
                <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" role="alert">
                  {actionError}
                </div>
              )}
              <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">
                <button type="button" className={cx(btnOutline, "max-sm:w-full")} onClick={() => close()} disabled={Boolean(busy)}>
                  Close
                </button>
                {task && editable && (
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                    {pending > 0 && <span className="text-center text-xs font-medium text-amber-700 dark:text-amber-300">{pending} line(s) left</span>}
                    <div className="flex gap-2 max-sm:[&>*]:flex-1">
                      <button type="button" className={btnBlue} onClick={() => void run("save")} disabled={Boolean(busy) || !dirty}>
                        <Save size={16} /> {busy === "save" ? "Saving..." : "Save Draft"}
                      </button>
                      {task.can_pause && (
                        <button
                          type="button"
                          className={cx(btnBlue, "bg-purple-600! from-purple-600! to-purple-700! hover:from-purple-600! hover:to-purple-800!")}
                          onClick={() => void run("pause")}
                          disabled={Boolean(busy)}
                        >
                          <CirclePause size={16} /> {busy === "pause" ? "Pausing..." : "Pause"}
                        </button>
                      )}
                      <button
                        type="button"
                        className={btnRed}
                        onClick={() => {
                          setActionError(null);
                          setConfirmOpen(true);
                        }}
                        disabled={Boolean(busy) || pending > 0}
                        title={pending > 0 ? `${pending} line(s) left` : undefined}
                      >
                        <Send size={16} /> Submit
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {task && (
        <ConfirmDialog
          open={confirmOpen}
          busy={busy === "submit"}
          error={actionError}
          title={`Submit ${task.task_number}?`}
          message={`All ${lines.length} line(s) are counted.${entries.length ? ` ${entries.length} unsaved count(s) are saved first.` : ""} After submitting, the counts can no longer be changed.`}
          confirmLabel="Submit task"
          tone="red"
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => void run("submit")}
        />
      )}
    </div>
  );
}
