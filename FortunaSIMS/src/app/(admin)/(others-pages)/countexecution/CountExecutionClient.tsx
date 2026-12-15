"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CirclePause, ClipboardList, Download, ListChecks, Lock, RefreshCw, RotateCcw, Search, SearchX, Send, Timer, type LucideIcon } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, NoAccess, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_BLUE, StatMeter, StatTile } from "@/components/cycle-count/StatLine";
import { TaskStatusBadge, taskTone } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  asideCardCls,
  btnGhost,
  btnRed,
  cx,
  filterBarCls,
  formatDate,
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
import { ccApi, errorMessage, fetchAllTasks } from "@/lib/cycleCountApi";
import ExecuteDialog from "./ExecuteDialog";
import { modeTone, ProgressBar } from "./TaskUi";

const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const COLUMNS = ["Task", "Plan", "Warehouse", "Mode", "Scope", "Assignee", "Due", "Status", "Progress", "Actions"];
const TASK_ICONS: Record<string, LucideIcon> = { Assigned: ClipboardList, "In Progress": Timer, Paused: CirclePause, Submitted: Send, Closed: Lock };

export default function CountExecutionClient() {
  const searchParams = useSearchParams();
  const { toast, showToast, clearToast } = useToast();
  const linkSearch = (searchParams.get("search") || "").trim();

  const [searchText, setSearchText] = useState(linkSearch);
  const [search, setSearch] = useState(linkSearch);
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const base = useCcQuery("exec-base", async (signal) => {
    const me = (await ccApi.me(signal)).data;
    const allowed = me.permissions.count || me.permissions.manage;
    const options = allowed ? (await ccApi.taskOptions(signal)).data : null;
    return { me, options };
  });
  const me = base.data?.me;
  const options = base.data?.options;

  const filters = useMemo(
    () => ({ search, warehouse_id: warehouseId, status, assigned_user_id: options?.can_view_all ? assigneeId : "" }),
    [search, warehouseId, status, assigneeId, options?.can_view_all]
  );
  const query = useMemo(() => ({ ...filters, page, page_size: limit }), [filters, page, limit]);
  const tasks = useCcQuery(options ? JSON.stringify(query) : null, (signal) => ccApi.tasks(query, signal));

  const shown = tasks.data || tasks.lastData;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  const changeFilter = (setter: (value: string) => void) => (event: React.ChangeEvent<HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };

  const resetFilters = () => {
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setStatus("");
    setAssigneeId("");
    setPage(1);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllTasks(filters);
      downloadCsv(
        "count-execution",
        ["Task ID", "Plan No", "Plan Type", "Count Mode", "Warehouse", "Assignee", "Due Date", "Status", "Progress %"],
        all.map((t) => [t.task_number, t.count_number, t.plan_type, t.count_mode, t.warehouse_code, t.assignee_name, t.due_date || "", t.display_status, t.progress_pct])
      );
      showToast("success", `Exported ${all.length} task(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const noAccess = me && !options;

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Count Execution" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>Count Execution</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">Counters execute assigned tasks (Web). Blind mode hides system qty; Non-blind shows it.</p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1">
              <button type="button" className={btnRed} onClick={exportCsv} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export to CSV"}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={btnGhost} onClick={tasks.reload} disabled={!options} aria-label="Refresh" title="Refresh">
                <RefreshCw size={16} className={cx(tasks.loading && "animate-spin")} /> <span className="max-sm:sr-only">Refresh</span>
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
            <NoAccess message={`Count Execution needs the count or manage permission (you are signed in as ${me.role}).`} />
          </div>
        )}

        <div className={cx(filterBarCls, "mb-4")}>
          <div className={cx("grid grid-cols-1 gap-3 sm:grid-cols-2", options?.can_view_all ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
            <div className="sm:col-span-2 lg:col-span-1">
              <label className={labelCls} htmlFor="ce-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="ce-search" className={cx(inputCls, "pl-9")} placeholder="Task ID / Plan No / BIN / SKU / Assignee" value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="ce-warehouse">Warehouse</label>
              <select id="ce-warehouse" className={inputCls} value={warehouseId} onChange={changeFilter(setWarehouseId)} disabled={!options}>
                <option value="">All</option>
                {options?.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>
                    {w.warehouse_code} • {w.warehouse_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="ce-status">Task Status</label>
              <select id="ce-status" className={inputCls} value={status} onChange={changeFilter(setStatus)} disabled={!options}>
                <option value="">All</option>
                {options?.statuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            {options?.can_view_all && (
              <div>
                <label className={labelCls} htmlFor="ce-assignee">Assignee</label>
                <select id="ce-assignee" className={inputCls} value={assigneeId} onChange={changeFilter(setAssigneeId)}>
                  <option value="">All</option>
                  {options.assignees.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {u.employee_id ? ` • ${u.employee_id}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
          <div className="min-w-0 2xl:col-span-9">
            {tasks.error && (
              <div className="mb-4">
                <ErrorBanner message={tasks.error} onRetry={tasks.reload} />
              </div>
            )}

            <div className={tableWrapCls}>
              <table className="w-full border-collapse text-sm">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {COLUMNS.map((head) => (
                      <th key={head} className={cx(thCls, "text-brand-500 dark:text-brand-300", head === "Actions" && stickyEndHeadCls)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {(tasks.loading || (!base.data && !base.error)) && !rows.length && <SkeletonRows rows={5} cols={COLUMNS.length} />}

                  {rows.map((t) => (
                    <tr key={t.assignment_id} className={cx(trCls, tasks.loading && "opacity-60")}>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold text-gray-800 dark:text-white/90">{t.task_number || "-"}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{t.plan_type}</div>
                        {t.recount_round > 0 && <div className="text-xs text-amber-600 dark:text-amber-400">Recount round {t.recount_round}</div>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold">{t.count_number}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{t.scope_type}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="whitespace-nowrap font-semibold">{t.warehouse_code}</div>
                        <div className="max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400" title={t.warehouse_name}>{t.warehouse_name}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={cx("inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ring-current/15", modeTone(t.count_mode))}>{t.count_mode}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="max-w-[200px] truncate font-semibold" title={t.scope_summary || ""}>{t.scope_summary || "-"}</div>
                        <div className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">
                          Lines: <span className="font-semibold">{t.lines_total}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold">{t.assignee_name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{t.assignee_employee_id || "-"}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(t.due_date)}</td>
                      <td className="px-4 py-3">
                        <TaskStatusBadge status={t.display_status} />
                      </td>
                      <td className="min-w-[160px] px-4 py-3">
                        <ProgressBar value={t.progress_pct} />
                      </td>
                      <td className={cx(stickyEndCls, "whitespace-nowrap px-4 py-3")}>
                        <button
                          type="button"
                          className={cx(linkBtn, t.can_edit ? "text-blue-light-600 dark:text-blue-light-300" : "text-gray-600 dark:text-gray-300")}
                          onClick={() => setActiveId(t.assignment_id)}
                        >
                          {t.can_edit ? "Execute" : "View"}
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!tasks.loading && !tasks.error && options && rows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                          <SearchX size={22} />
                        </div>
                        No tasks found.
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
                <label htmlFor="ce-limit">Records per page:</label>
                <select
                  id="ce-limit"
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
                <button type="button" disabled={page <= 1 || tasks.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
                  Previous
                </button>
                <span>
                  Page {Math.min(page, totalPages)} of {totalPages}
                </span>
                <button type="button" disabled={page >= totalPages || tasks.loading} onClick={() => setPage((p) => p + 1)} className={pagerBtnCls}>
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
                <StatTile label="Total Tasks" value={summary?.total ?? "-"} tone={STAT_BLUE} icon={ListChecks} active={status === ""} onClick={() => { setStatus(""); setPage(1); }} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5 2xl:grid-cols-1">
                  {options?.statuses.map((s) => (
                    <StatTile
                      key={s}
                      label={s}
                      value={summary?.byStatus[s] ?? "-"}
                      tone={taskTone(s)}
                      icon={TASK_ICONS[s] || ClipboardList}
                      active={status === s}
                      onClick={() => {
                        setStatus(s);
                        setPage(1);
                      }}
                    />
                  ))}
                </div>
                <div className="my-3 border-t border-gray-100 dark:border-gray-800" />
                <StatMeter label="Avg Progress %" value={summary ? Number(summary.avgProgress).toFixed(0) : "-"} percent={Number(summary?.avgProgress) || 0} tone={STAT_BLUE} />
              </div>
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Tip:</span> Execute → Save Draft/Pause → Submit for Supervisor.
              </div>
              {me && (
                <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  Signed in as <span className="font-semibold">{me.name}</span> ({me.role}).
                  {options && !options.can_view_all && " You see only the tasks assigned to you."}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {activeId && options && (
        <ExecuteDialog
          taskId={activeId}
          countMethods={options.countMethods}
          onClose={(message) => {
            setActiveId(null);
            if (message) showToast("success", message);
            tasks.reload();
          }}
          notify={showToast}
        />
      )}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
