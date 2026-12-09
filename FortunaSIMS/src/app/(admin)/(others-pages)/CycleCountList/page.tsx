"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Plus, RefreshCw, RotateCcw, Search, Settings } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import ConfirmDialog, { type ConfirmRemarks } from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner, SkeletonRows } from "@/components/cycle-count/PageState";
import SettingsDialog from "@/components/cycle-count/SettingsDialog";
import { ApprovalBadge, PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcBase, useCcQuery } from "@/components/cycle-count/useCcData";
import {
  btnBlue,
  btnOutline,
  btnRed,
  cx,
  countTypeLabel,
  formatDate,
  formatMoney,
  inputCls,
  labelCls,
  linkBtn,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPlanListRow } from "@/types/cycleCount";

const PAGE_SIZES = [10, 20, 50, 100];
const EXPORT_PAGE_SIZE = 100;
const SEARCH_DELAY_MS = 400;

type PendingAction = { kind: "release" | "delete" | "close"; plan: CcPlanListRow } | null;

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export default function CycleCountListPage() {
  const router = useRouter();
  const base = useCcBase();
  const { toast, showToast, clearToast } = useToast();

  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [countType, setCountType] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[0]);

  const [pending, setPending] = useState<PendingAction>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const dateError = dateFrom && dateTo && dateFrom > dateTo ? "From date is after To date." : "";
  const filters = useMemo(
    () => ({
      search,
      warehouse_id: warehouseId,
      count_type: countType,
      date_from: dateError ? "" : dateFrom,
      date_to: dateError ? "" : dateTo,
    }),
    [search, warehouseId, countType, dateFrom, dateTo, dateError]
  );
  const query = useMemo(() => ({ ...filters, status, page, limit }), [filters, status, page, limit]);
  const plans = useCcQuery(base.data ? JSON.stringify(query) : null, (signal) => ccApi.plans(query, signal));

  const me = base.data?.me;
  const options = base.data?.options;
  const shown = plans.data || plans.lastData;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  const resetFilters = () => {
    setStatus("");
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setCountType("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const changeFilter = (setter: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };

  const openAction = (kind: "release" | "delete" | "close", plan: CcPlanListRow) => {
    setActionError(null);
    setPending({ kind, plan });
  };

  const runAction = async (remarks: string) => {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      const { plan, kind } = pending;
      const result =
        kind === "release"
          ? await ccApi.releasePlan(plan.cycle_count_id)
          : kind === "delete"
            ? await ccApi.deletePlan(plan.cycle_count_id)
            : await ccApi.closePlan(plan.cycle_count_id, remarks);
      setPending(null);
      showToast("success", result.message);
      plans.reload();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: CcPlanListRow[] = [];
      let exportPage = 1;
      let pages = 1;
      do {
        const result = await ccApi.plans({ ...filters, status, page: exportPage, limit: EXPORT_PAGE_SIZE });
        all.push(...result.data);
        pages = result.pagination.totalPages;
        exportPage += 1;
      } while (exportPage <= pages);

      const header = ["Plan No", "Type", "Warehouse", "Plan Date", "Status", "Approval", "Count Mode", "Lines", "Counted", "Variance Lines", "Net Variance Value", "Counters", "Created By"];
      const lines = all.map((plan) =>
        [
          plan.count_number,
          countTypeLabel(plan.count_type),
          `${plan.warehouse_code} - ${plan.warehouse_name}`,
          plan.plan_date,
          plan.count_status,
          plan.approval_status,
          plan.count_mode,
          plan.line_count,
          plan.counted_lines,
          plan.variance_lines,
          plan.net_variance_value,
          plan.counters,
          plan.created_by_name,
        ]
          .map(csvCell)
          .join(",")
      );
      const blob = new Blob([`\uFEFF${[header.map(csvCell).join(","), ...lines].join("\r\n")}`], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `count-plans-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      showToast("success", `Exported ${all.length} plan(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const confirmProps = (() => {
    if (!pending) return null;
    const { kind, plan } = pending;
    if (kind === "release") {
      return {
        title: `Release ${plan.count_number}?`,
        message: "Releasing locks the scope and creates the count lines from current stock. The plan can no longer be edited.",
        confirmLabel: "Release plan",
        tone: "blue" as const,
      };
    }
    if (kind === "delete") {
      return {
        title: `Delete draft ${plan.count_number}?`,
        message: "The draft and its scope are removed. Its history entry is kept.",
        confirmLabel: "Delete draft",
        tone: "red" as const,
      };
    }
    const remarks: ConfirmRemarks = {
      label: "Reason for closing",
      required: plan.count_status !== "Posted",
      placeholder: plan.count_status === "Posted" ? "Optional note" : "Why is this plan closed without posting?",
    };
    return {
      title: `Close ${plan.count_number}?`,
      message:
        plan.count_status === "Posted"
          ? "The plan is posted. Closing makes it read-only."
          : "This plan is not posted. Closing stops all open counting tasks and no stock is adjusted.",
      confirmLabel: "Close plan",
      tone: "red" as const,
      remarks,
    };
  })();

  return (
    <div className="space-y-4">
      <PageBreadcrumb pageTitle="Cycle Count" />

      <div className="min-h-screen rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-gray-800 dark:text-white">Count Plan List</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">
              {options ? options.planStatuses.join(" → ") : "Loading workflow..."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {me?.permissions.manage && (
              <button type="button" className={btnBlue} onClick={() => router.push("/NewCCPForm")}>
                <Plus size={16} /> Create Count Plan
              </button>
            )}
            <button type="button" className={btnRed} onClick={exportCsv} disabled={exporting || !rows.length}>
              <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
            </button>
            <button type="button" className={btnOutline} onClick={plans.reload} disabled={!base.data}>
              <RefreshCw size={16} className={cx(plans.loading && "animate-spin")} /> Refresh
            </button>
            <button type="button" className={btnOutline} onClick={resetFilters}>
              <RotateCcw size={16} /> Reset Filters
            </button>
            {me?.permissions.settings && options && (
              <button type="button" className={btnOutline} onClick={() => setSettingsOpen(true)}>
                <Settings size={16} /> Settings
              </button>
            )}
          </div>
        </div>

        {base.error && <ErrorBanner message={base.error} onRetry={base.reload} />}

        {options && (
          <div className="mb-4 flex flex-wrap gap-2" role="tablist">
            {[{ key: "", label: "All", count: summary?.total }, ...options.planStatuses.map((s) => ({ key: s, label: s, count: summary?.byStatus[s] }))].map((tab) => {
              const active = status === tab.key;
              return (
                <button
                  key={tab.label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setStatus(tab.key);
                    setPage(1);
                  }}
                  className={cx(
                    "rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-95",
                    active
                      ? "bg-blue-light-500 text-white shadow"
                      : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-white/5"
                  )}
                >
                  {tab.label}
                  <span className={cx("ml-2 rounded-full px-2 py-0.5 text-xs font-bold", active ? "bg-white/20 text-white" : "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300")}>
                    {tab.count ?? "-"}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
          <div className="min-w-0 2xl:col-span-9">
            <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-12">
              <div className="md:col-span-6">
                <label className={labelCls} htmlFor="cc-search">Search</label>
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input id="cc-search" className={cx(inputCls, "pl-9")} placeholder="Plan number or warehouse" value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
                </div>
              </div>
              <div className="md:col-span-3">
                <label className={labelCls} htmlFor="cc-warehouse">Warehouse</label>
                <select id="cc-warehouse" className={inputCls} value={warehouseId} onChange={changeFilter(setWarehouseId)}>
                  <option value="">All warehouses</option>
                  {base.data?.warehouses.map((w) => (
                    <option key={w.warehouse_id} value={w.warehouse_id}>
                      {w.warehouse_code} - {w.warehouse_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className={labelCls} htmlFor="cc-type">Plan type</label>
                <select id="cc-type" className={inputCls} value={countType} onChange={changeFilter(setCountType)}>
                  <option value="">All types</option>
                  {options?.countTypes.map((type) => (
                    <option key={type} value={type}>{countTypeLabel(type)}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className={labelCls} htmlFor="cc-from">Plan date from</label>
                <input id="cc-from" type="date" className={inputCls} value={dateFrom} onChange={changeFilter(setDateFrom)} />
              </div>
              <div className="md:col-span-3">
                <label className={labelCls} htmlFor="cc-to">Plan date to</label>
                <input id="cc-to" type="date" className={cx(inputCls, dateError && "border-red-400")} value={dateTo} onChange={changeFilter(setDateTo)} />
                {dateError && <p className="mt-1 text-xs font-medium text-red-600">{dateError}</p>}
              </div>
            </div>

            {plans.error && (
              <div className="mb-4">
                <ErrorBanner message={plans.error} onRetry={plans.reload} />
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {["Plan No", "Warehouse", "Type", "Plan Date", "Status", "Progress", "Variance", "Counters", "Actions"].map((head) => (
                      <th key={head} className="whitespace-nowrap px-4 py-3 text-left font-semibold text-brand-500 dark:text-brand-300">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {plans.loading && !rows.length && <SkeletonRows rows={5} cols={9} />}

                  {rows.map((plan) => {
                    const progress = plan.line_count ? Math.round((plan.counted_lines / plan.line_count) * 100) : 0;
                    return (
                      <tr key={plan.cycle_count_id} className={cx("border-b border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5", plans.loading && "opacity-60")}>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Link href={`/NewCCPForm?mode=view&id=${plan.cycle_count_id}`} className="font-semibold text-blue-light-600 hover:underline dark:text-blue-light-300">
                            {plan.count_number}
                          </Link>
                          <div className="text-xs text-gray-500 dark:text-gray-400">by {plan.created_by_name || "-"}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="whitespace-nowrap font-semibold">{plan.warehouse_code}</div>
                          <div className="max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400" title={plan.warehouse_name}>{plan.warehouse_name}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold">{countTypeLabel(plan.count_type)}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">
                            {plan.count_mode}
                            {plan.frequency ? ` · ${plan.frequency}` : ""}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">{formatDate(plan.plan_date)}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <PlanStatusBadge status={plan.count_status} />
                            {plan.approval_status && plan.approval_status !== "Approved" && <ApprovalBadge status={plan.approval_status} />}
                          </div>
                        </td>
                        <td className="min-w-[140px] px-4 py-3">
                          {plan.count_status === "Draft" ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400">Not released</span>
                          ) : (
                            <>
                              <div className="text-xs font-semibold">
                                {plan.counted_lines} / {plan.line_count} lines
                              </div>
                              <div className="mt-1 h-1.5 w-full rounded-full bg-gray-200 dark:bg-white/10">
                                <div className="h-1.5 rounded-full bg-blue-light-500" style={{ width: `${progress}%` }} />
                              </div>
                            </>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {plan.variance_lines === null ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400">Hidden (blind count)</span>
                          ) : plan.variance_lines ? (
                            <>
                              <div className="font-semibold">{plan.variance_lines} line(s)</div>
                              <div className={cx("text-xs", (plan.net_variance_value || 0) < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400")}>
                                {formatMoney(plan.net_variance_value)}
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-gray-500 dark:text-gray-400">None</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold">{plan.counters}</div>
                          {plan.open_tasks > 0 && <div className="text-xs text-amber-600 dark:text-amber-400">{plan.open_tasks} open</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            <Link href={`/NewCCPForm?mode=view&id=${plan.cycle_count_id}`} className={cx(linkBtn, "text-blue-light-600 dark:text-blue-light-300")}>
                              View
                            </Link>
                            {plan.actions.edit && (
                              <Link href={`/NewCCPForm?mode=edit&id=${plan.cycle_count_id}`} className={cx(linkBtn, "text-brand-500")}>
                                Edit
                              </Link>
                            )}
                            {plan.actions.release && (
                              <button type="button" className={cx(linkBtn, "text-emerald-700 dark:text-emerald-400")} onClick={() => openAction("release", plan)}>
                                Release
                              </button>
                            )}
                            {plan.actions.assign && (
                              <Link href={`/CCPAssignment?id=${plan.cycle_count_id}`} className={cx(linkBtn, "text-indigo-600 dark:text-indigo-300")}>
                                Assign
                              </Link>
                            )}
                            {plan.actions.delete && (
                              <button type="button" className={cx(linkBtn, "text-red-600 dark:text-red-400")} onClick={() => openAction("delete", plan)}>
                                Delete
                              </button>
                            )}
                            {plan.actions.close && (
                              <button type="button" className={cx(linkBtn, "text-gray-600 dark:text-gray-300")} onClick={() => openAction("close", plan)}>
                                Close
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {!plans.loading && !plans.error && base.data && rows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        No count plans match these filters.
                        {me?.permissions.manage && (
                          <>
                            {" "}
                            <Link href="/NewCCPForm" className="font-semibold text-blue-light-600 hover:underline">
                              Create one
                            </Link>
                            .
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-6 flex flex-col gap-4 text-sm md:flex-row md:items-center md:justify-between">
              <div className="text-gray-500 dark:text-gray-300">
                {paging && paging.total > 0
                  ? `Showing ${(paging.page - 1) * paging.limit + 1} to ${Math.min(paging.page * paging.limit, paging.total)} of ${paging.total} plans`
                  : "Showing 0 plans"}
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <label htmlFor="cc-limit">Records per page:</label>
                <select
                  id="cc-limit"
                  value={limit}
                  onChange={(event) => {
                    setLimit(Number(event.target.value));
                    setPage(1);
                  }}
                  className="rounded-md border border-gray-200 px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-900"
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <button type="button" disabled={page <= 1 || plans.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-md border border-gray-200 px-3 py-1 disabled:opacity-50 dark:border-gray-700">
                  Previous
                </button>
                <span>
                  Page {Math.min(page, totalPages)} of {totalPages}
                </span>
                <button type="button" disabled={page >= totalPages || plans.loading} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-gray-200 px-3 py-1 disabled:opacity-50 dark:border-gray-700">
                  Next
                </button>
              </div>
            </div>
          </div>

          <div className="2xl:col-span-3">
            <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-950">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <div className="mt-4 space-y-3 text-sm dark:text-gray-200">
                <div className="flex items-center justify-between">
                  <span className="text-gray-600 dark:text-gray-300">Total plans</span>
                  <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold dark:bg-white/10">{summary?.total ?? "-"}</span>
                </div>
                {options?.planStatuses.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setStatus(s);
                      setPage(1);
                    }}
                    className="flex w-full items-center justify-between rounded-lg text-left hover:bg-gray-50 dark:hover:bg-white/5"
                  >
                    <PlanStatusBadge status={s} />
                    <span className="font-semibold">{summary?.byStatus[s] ?? "-"}</span>
                  </button>
                ))}
              </div>
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                Counts follow the filters (warehouse, type, dates, search).
              </div>
              {me && (
                <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  Signed in as <span className="font-semibold">{me.name}</span> ({me.role}).
                  {!me.permissions.manage && " You can view plans; creating and changing plans needs a manager role."}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {confirmProps && (
        <ConfirmDialog
          open
          busy={busy}
          error={actionError}
          onClose={() => setPending(null)}
          onConfirm={runAction}
          {...confirmProps}
        />
      )}

      {options && (
        <SettingsDialog
          open={settingsOpen}
          countModes={options.countModes}
          onClose={() => setSettingsOpen(false)}
          onSaved={(message) => {
            setSettingsOpen(false);
            showToast("success", message);
          }}
        />
      )}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
