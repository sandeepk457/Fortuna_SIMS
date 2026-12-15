"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BadgeCheck, ClipboardList, Download, Hourglass, ListChecks, Lock, RefreshCw, RotateCcw, Search, SearchX, Timer, type LucideIcon } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, NoAccess, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_AMBER, STAT_BLUE, StatLine, StatTile } from "@/components/cycle-count/StatLine";
import { QueueStatusBadge, queueTone, SeverityBadge } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  asideCardCls,
  btnGhost,
  btnRed,
  cx,
  filterBarCls,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  inputCls,
  labelCls,
  linkBtn,
  pageCardCls,
  pageCls,
  pageTitleCls,
  pagerBtnCls,
  pagerCls,
  pagerSelectCls,
  stickyEndCls,
  stickyEndHeadCls,
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllRecounts } from "@/lib/cycleCountApi";
import type { CcRecountRow } from "@/types/cycleCount";
import { modeTone } from "../countexecution/TaskUi";
import AssignRecountDialog from "./AssignRecountDialog";
import { qtyTone, rulesText, signedQty } from "./RecountUi";
import TaskViewDialog from "./TaskViewDialog";

const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const HIDDEN = "Hidden";
const COLUMNS = ["Queue ID", "Plan / Task", "Warehouse", "Scope", "SKUs", "Variance", "Severity", "Queue Status", "Assigned", "Actions"];
const QUEUE_ICONS: Record<string, LucideIcon> = { Queued: Hourglass, Assigned: ClipboardList, "In-Recount": Timer, Resolved: BadgeCheck, Closed: Lock };

const queueId = (r: CcRecountRow) => (r.row_type === "task" ? r.task_number || "-" : r.count_number);

export default function RecountQueueClient() {
  const { toast, showToast, clearToast } = useToast();

  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [active, setActive] = useState<CcRecountRow | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const base = useCcQuery("recount-base", async (signal) => {
    const me = (await ccApi.me(signal)).data;
    const options = me.permissions.manage ? (await ccApi.recountOptions(signal)).data : null;
    return { me, options };
  });
  const me = base.data?.me;
  const options = base.data?.options;

  const filters = useMemo(() => ({ search, warehouse_id: warehouseId, status, severity }), [search, warehouseId, status, severity]);
  const query = useMemo(() => ({ ...filters, page, limit }), [filters, page, limit]);
  const list = useCcQuery(options ? JSON.stringify(query) : null, (signal) => ccApi.recountQueue(query, signal));

  const shown = list.data || list.lastData;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  const changeFilter = (setter: (value: string) => void) => (event: React.ChangeEvent<HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };

  const pickStatus = (value: string) => {
    setStatus(value);
    setPage(1);
  };

  const resetFilters = () => {
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setStatus("");
    setSeverity("");
    setPage(1);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllRecounts(filters);
      downloadCsv(
        "recount-queue",
        ["Queue ID", "Plan No", "Task ID", "Plan Type", "Count Mode", "Warehouse", "Scope Type", "Scope", "Lines", "SKU Count", "Variance Qty", "Abs Variance", "Variance Value", "Severity", "Queue Status", "First Counter", "Assigned To", "Recount Due", "Last Activity"],
        all.map((r) => [
          queueId(r),
          r.count_number,
          r.task_number || "",
          r.plan_type,
          r.count_mode,
          r.warehouse_code,
          r.scope_type,
          r.scope_summary || "",
          r.line_count,
          r.sku_count,
          r.variance_qty ?? HIDDEN,
          r.abs_variance ?? HIDDEN,
          r.variance_value ?? HIDDEN,
          r.severity,
          r.queue_status,
          r.first_counters.join(" | "),
          r.assignee_name || "",
          r.due_date || "",
          r.last_activity || "",
        ])
      );
      showToast("success", `Exported ${all.length} queue row(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const noAccess = me && !options;

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Recount Queue" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>Recount Queue</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">Variance over the plan rules → auto queue. Supervisor assigns a recount → counter recounts → resolved → closed at reconciliation.</p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1">
              <button type="button" className={btnRed} onClick={exportCsv} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export to CSV"}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={btnGhost} onClick={list.reload} disabled={!options} aria-label="Refresh" title="Refresh">
                <RefreshCw size={16} className={cx(list.loading && "animate-spin")} /> <span className="max-sm:sr-only">Refresh</span>
              </button>
              <button type="button" className={btnGhost} onClick={resetFilters} aria-label="Reset Filters" title="Reset Filters">
                <RotateCcw size={16} /> <span className="max-sm:sr-only">Reset Filters</span>
              </button>
            </div>
          </div>
        </div>

        {base.error && (
          <div className="mb-4">
            <ErrorBanner message={base.error} onRetry={base.reload} />
          </div>
        )}
        {noAccess && (
          <div className="mb-4">
            <NoAccess message={`Recount Queue needs the manage permission (you are signed in as ${me.role}).`} />
          </div>
        )}

        <div className={cx(filterBarCls, "mb-4")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="rq-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="rq-search" className={cx(inputCls, "pl-9")} placeholder="Plan / Task / Warehouse / BIN / SKU / Counter" value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} disabled={!options} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="rq-warehouse">Warehouse</label>
              <select id="rq-warehouse" className={inputCls} value={warehouseId} onChange={changeFilter(setWarehouseId)} disabled={!options}>
                <option value="">All</option>
                {options?.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>
                    {w.warehouse_code} • {w.warehouse_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="rq-status">Queue Status</label>
              <select id="rq-status" className={inputCls} value={status} onChange={changeFilter(setStatus)} disabled={!options}>
                <option value="">All</option>
                {options?.statuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="rq-severity">Severity</label>
              <select id="rq-severity" className={inputCls} value={severity} onChange={changeFilter(setSeverity)} disabled={!options}>
                <option value="">All</option>
                {options?.severities.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="mb-4 rounded-2xl border border-gray-200/80 bg-gray-50/80 p-4 text-sm dark:border-gray-800 dark:bg-white/[0.02]">
          <div className="font-semibold text-gray-800 dark:text-white/90">Variance Rules (Auto Queue)</div>
          <div className="mt-1 text-xs text-gray-600 dark:text-gray-300">
            A counted line is queued when <span className="font-semibold">Abs(Variance %) is over the plan tolerance %</span> or <span className="font-semibold">Abs(Variance value) reaches the plan high-value limit</span>. Each plan&apos;s rules show on its row and in the popup. Severity: Critical = high-value mismatch, High = over 2× tolerance, Medium = over tolerance, Low = added by request.
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
          <div className="min-w-0 2xl:col-span-9">
            {list.error && (
              <div className="mb-4">
                <ErrorBanner message={list.error} onRetry={list.reload} />
              </div>
            )}

            <div className={tableWrapCls}>
              <table className="w-full border-collapse text-[13px]">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {COLUMNS.map((head) => (
                      <th key={head} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", head === "Actions" && stickyEndHeadCls)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {(list.loading || (!base.data && !base.error)) && !rows.length && <SkeletonRows rows={5} cols={COLUMNS.length} />}

                  {rows.map((r) => (
                    <tr key={`${r.row_type}-${r.row_id}`} className={cx(trCls, list.loading && "opacity-60")}>
                      <td className="whitespace-nowrap px-2 py-3">
                        <div className="font-semibold text-gray-800 dark:text-white/90">{queueId(r)}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">
                          {r.row_type === "task" ? `Recount round ${r.recount_round}` : `Queued • round ${r.next_round ?? "-"}${r.mixed_rounds ? " (mixed)" : ""}`}
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{r.plan_type}</div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="whitespace-nowrap font-semibold">{r.count_number}</div>
                        <div className="max-w-[92px] truncate text-xs text-gray-500 dark:text-gray-400" title={r.first_counters.join(", ")}>Counter: {r.first_counters.join(", ") || "-"}</div>
                        <span className={cx("mt-1 inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-current/15", modeTone(r.count_mode))}>{r.count_mode}</span>
                      </td>
                      <td className="px-2 py-3">
                        <div className="max-w-[80px] truncate font-semibold" title={r.warehouse_code}>{r.warehouse_code}</div>
                        <div className="max-w-[80px] truncate text-xs text-gray-500 dark:text-gray-400" title={r.warehouse_name}>{r.warehouse_name}</div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="font-semibold">{r.scope_type}</div>
                        <div className="max-w-[80px] truncate text-xs text-gray-500 dark:text-gray-400" title={r.scope_summary || ""}>{r.scope_summary || "-"}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3">
                        <div className="font-semibold">{r.sku_count}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">Lines: {r.line_count}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3">
                        <div className={cx("font-semibold tabular-nums", qtyTone(r.variance_qty))}>{signedQty(r.variance_qty, HIDDEN)}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">Abs: {r.abs_variance === null ? HIDDEN : formatQty(r.abs_variance)}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{r.variance_value === null ? HIDDEN : formatMoney(r.variance_value)}</div>
                      </td>
                      <td className="px-2 py-3" title={rulesText(r)}>
                        <SeverityBadge severity={r.severity} />
                      </td>
                      <td className="px-2 py-3">
                        <QueueStatusBadge status={r.queue_status} />
                        <div className="mt-1 max-w-[88px] text-[11px] leading-4 text-gray-500 dark:text-gray-400">{formatDateTime(r.last_activity)}</div>
                      </td>
                      <td className="px-2 py-3">
                        {r.assignee_name ? (
                          <>
                            <span className="inline-block max-w-[96px] truncate rounded-full bg-blue-light-50 px-2.5 py-1 text-xs font-semibold text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300" title={r.assignee_name}>{r.assignee_name}</span>
                            <div className="mt-1 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">Due: {formatDate(r.due_date)}</div>
                          </>
                        ) : (
                          <span className="text-sm text-gray-500 dark:text-gray-400">—</span>
                        )}
                      </td>
                      <td className={cx(stickyEndCls, "px-2 py-3")}>
                        <button
                          type="button"
                          className={cx(linkBtn, "max-w-[4.5rem] leading-4", r.row_type === "plan" ? "text-blue-light-600 dark:text-blue-light-300" : "text-gray-600 dark:text-gray-300")}
                          onClick={() => setActive(r)}
                        >
                          {r.row_type === "plan" ? "View / Assign" : "View"}
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!list.loading && !list.error && options && rows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                          <SearchX size={22} />
                        </div>
                        No records found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className={pagerCls}>
              <div className="text-gray-500 dark:text-gray-300">
                {paging && paging.total > 0
                  ? `Showing ${(paging.page - 1) * paging.limit + 1} to ${Math.min(paging.page * paging.limit, paging.total)} of ${paging.total} entries`
                  : "Showing 0 entries"}
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <label htmlFor="rq-limit">Records per page:</label>
                <select
                  id="rq-limit"
                  value={limit}
                  onChange={(event) => {
                    setLimit(Number(event.target.value));
                    setPage(1);
                  }}
                  className={pagerSelectCls}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <button type="button" disabled={page <= 1 || list.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
                  Previous
                </button>
                <span>
                  Page {Math.min(page, totalPages)} of {totalPages}
                </span>
                <button type="button" disabled={page >= totalPages || list.loading} onClick={() => setPage((p) => p + 1)} className={pagerBtnCls}>
                  Next
                </button>
              </div>
            </div>
          </div>

          <div className="min-w-0 2xl:col-span-3">
            <div className={cx(asideCardCls, "2xl:sticky 2xl:top-24")}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <div className="mt-4 space-y-3 text-sm dark:text-gray-200">
                <StatTile label="Total Queue" value={summary?.total ?? "-"} tone={STAT_BLUE} icon={ListChecks} active={status === ""} onClick={() => pickStatus("")} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5 2xl:grid-cols-1">
                  {options?.statuses.map((s) => (
                    <StatTile key={s} label={s} value={summary?.byStatus[s] ?? "-"} tone={queueTone(s)} icon={QUEUE_ICONS[s] || ClipboardList} active={status === s} onClick={() => pickStatus(s)} />
                  ))}
                </div>
                <div className="my-3 border-t border-gray-100 dark:border-gray-800" />
                <StatLine label="High/Critical" value={summary?.highOrCritical ?? "-"} tone={STAT_AMBER} />
                <StatLine label="Avg Abs Variance" value={summary ? formatQty(summary.avgAbsVariance) : "-"} tone={STAT_BLUE} />
              </div>
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Tip:</span> Filters apply to the Queue, Quick Stats and Export.
              </div>
            </div>
          </div>
        </div>
      </div>

      {active?.row_type === "plan" && (
        <AssignRecountDialog
          row={active}
          onClose={(message) => {
            setActive(null);
            if (message) {
              showToast("success", message);
              list.reload();
            }
          }}
        />
      )}
      {active?.row_type === "task" && <TaskViewDialog row={active} onClose={() => setActive(null)} />}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
