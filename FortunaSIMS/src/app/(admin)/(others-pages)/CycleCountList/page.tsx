"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Download, ListChecks, Plus, RefreshCw, RotateCcw, Search, SearchX, Settings } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import ConfirmDialog, { type ConfirmRemarks } from "@/components/cycle-count/ConfirmDialog";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, SkeletonRows } from "@/components/cycle-count/PageState";
import SettingsDialog from "@/components/cycle-count/SettingsDialog";
import { STAT_AMBER, STAT_BLUE, StatLine, StatMeter, StatTile } from "@/components/cycle-count/StatLine";
import { ApprovalBadge, PlanStatusBadge, planIcon, planTone } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcBase, useCcQuery } from "@/components/cycle-count/useCcData";
import {
  asideCardCls,
  barCls,
  btnBlue,
  btnGhost,
  btnRed,
  cx,
  countTypeLabel,
  filterBarCls,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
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
  scopeKindLabel,
  scopeSummary,
  stickyEndCls,
  stickyEndHeadCls,
  segIdleCls,
  segOnCls,
  tableWrapCls,
  thCls,
  trackCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllPlans } from "@/lib/cycleCountApi";
import type { CcPlanListRow } from "@/types/cycleCount";

const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const COLUMNS = ["Plan No", "Warehouse", "Type", "Scope", "Plan Date", "Status", "SKUs", "Progress", "Variance", "Accuracy %", "Counters", "Actions"];

type PendingAction = { kind: "release" | "delete" | "close"; plan: CcPlanListRow } | null;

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
  const [limit, setLimit] = useState(PAGE_SIZES[1]);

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
      const all = await fetchAllPlans({ ...filters, status });
      const header = [
        "Plan No",
        "Created On",
        "Type",
        "Warehouse",
        "Scope Type",
        "Scope Value",
        "Plan Date",
        "Status",
        "Approval",
        "Count Mode",
        "SKU Count",
        "Lines",
        "Counted",
        "Variance Lines",
        "Variance Qty",
        "Variance Value",
        "Accuracy %",
        "Counters",
        "Assigned",
        "Created By",
      ];
      downloadCsv(
        "count-plans",
        header,
        all.map((plan) => [
          plan.count_number,
          formatDateTime(plan.created_at),
          countTypeLabel(plan.count_type),
          `${plan.warehouse_code} - ${plan.warehouse_name}`,
          scopeKindLabel(plan.scope_kind),
          scopeSummary(plan),
          plan.plan_date,
          plan.count_status,
          plan.approval_status,
          plan.count_mode,
          plan.sku_count,
          plan.line_count,
          plan.counted_lines,
          plan.variance_lines,
          plan.variance_qty,
          plan.variance_value,
          plan.accuracy_percent,
          plan.counters,
          (plan.assigned_user_names || []).join("|"),
          plan.created_by_name,
        ])
      );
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
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>Count Plan List</h2>
            {options ? (
              <ol className="mt-2 hidden flex-wrap items-center gap-1 sm:flex" aria-label="Plan workflow">
                {options.planStatuses.map((s, index) => (
                  <React.Fragment key={s}>
                    {index > 0 && (
                      <li aria-hidden="true" className="text-gray-300 dark:text-gray-600">
                        <ChevronRight size={12} />
                      </li>
                    )}
                    <li className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-current/15", planTone(s))}>{s}</li>
                  </React.Fragment>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">Loading workflow...</p>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1 max-sm:[&>*]:px-3 max-sm:[&>*]:leading-tight">
              {me?.permissions.manage && (
                <button type="button" className={btnBlue} onClick={() => router.push("/NewCCPForm")}>
                  <Plus size={16} /> Create Count Plan
                </button>
              )}
              <button type="button" className={btnRed} onClick={exportCsv} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={btnGhost} onClick={plans.reload} disabled={!base.data} aria-label="Refresh" title="Refresh">
                <RefreshCw size={16} className={cx(plans.loading && "animate-spin")} /> <span className="max-sm:sr-only">Refresh</span>
              </button>
              <button type="button" className={btnGhost} onClick={resetFilters} aria-label="Reset Filters" title="Reset Filters">
                <RotateCcw size={16} /> <span className="max-sm:sr-only">Reset Filters</span>
              </button>
              {me?.permissions.settings && options && (
                <button type="button" className={btnGhost} onClick={() => setSettingsOpen(true)} aria-label="Settings" title="Settings">
                  <Settings size={16} /> <span className="max-sm:sr-only">Settings</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {base.error && <ErrorBanner message={base.error} onRetry={base.reload} />}

        {options && (
          <div className="mb-4 rounded-2xl border border-gray-200/80 bg-gray-50/80 p-0.5 shadow-[inset_0_1px_2px_rgba(16,24,40,0.05)] dark:border-gray-800 dark:bg-white/[0.03]">
            <div
              className="custom-scrollbar flex snap-x snap-mandatory scroll-px-3 gap-1 overflow-x-auto overscroll-x-contain px-3 py-1 [mask-image:linear-gradient(to_right,transparent,#000_12px,#000_calc(100%-12px),transparent)]"
              role="tablist"
            >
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
                    className={active ? segOnCls : segIdleCls}
                  >
                    {tab.label}
                    <span className={cx("ml-1.5 rounded-full px-1.5 py-0.5 text-xs font-bold ring-1 ring-inset ring-current/15", active ? "bg-white/20 text-white" : tab.key ? planTone(tab.key) : STAT_BLUE)}>
                      {tab.count ?? "-"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className={cx(filterBarCls, "mb-4")}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6 xl:grid-cols-12">
            <div className="col-span-2 md:col-span-3">
              <label className={labelCls} htmlFor="cc-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="cc-search" className={cx(inputCls, "pl-9")} placeholder="Search Plan No / Warehouse / Type / Scope / Assigned" value={searchText} maxLength={100} onChange={(event) => setSearchText(event.target.value)} />
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 md:col-span-3">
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
            <div className="col-span-2 sm:col-span-1 md:col-span-2">
              <label className={labelCls} htmlFor="cc-type">Plan type</label>
              <select id="cc-type" className={inputCls} value={countType} onChange={changeFilter(setCountType)}>
                <option value="">All types</option>
                {options?.countTypes.map((type) => (
                  <option key={type} value={type}>{countTypeLabel(type)}</option>
                ))}
              </select>
            </div>
            <div className="min-w-0 md:col-span-2">
              <label className={labelCls} htmlFor="cc-from">Plan date from</label>
              <input id="cc-from" type="date" className={inputCls} value={dateFrom} onChange={changeFilter(setDateFrom)} />
            </div>
            <div className="min-w-0 md:col-span-2">
              <label className={labelCls} htmlFor="cc-to">Plan date to</label>
              <input id="cc-to" type="date" className={cx(inputCls, dateError && "border-red-400")} value={dateTo} onChange={changeFilter(setDateTo)} />
              {dateError && <p className="mt-1 text-xs font-medium text-red-600">{dateError}</p>}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
          <div className="min-w-0 2xl:col-span-9">
            {plans.error && (
              <div className="mb-4">
                <ErrorBanner message={plans.error} onRetry={plans.reload} />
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
                  {(plans.loading || (!base.data && !base.error)) && !rows.length && <SkeletonRows rows={5} cols={COLUMNS.length} />}

                  {rows.map((plan) => {
                    const progress = plan.line_count ? Math.round((plan.counted_lines / plan.line_count) * 100) : 0;
                    const scope = scopeSummary(plan);
                    return (
                      <tr key={plan.cycle_count_id} className={cx(trCls, plans.loading && "opacity-60")}>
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
                        <td className="px-4 py-3">
                          <div className="whitespace-nowrap font-semibold">{scopeKindLabel(plan.scope_kind)}</div>
                          <div className="max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400" title={scope}>{scope}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">{formatDate(plan.plan_date)}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <PlanStatusBadge status={plan.count_status} />
                            {plan.approval_status && plan.approval_status !== "Approved" && <ApprovalBadge status={plan.approval_status} />}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">{plan.sku_count ?? "-"}</td>
                        <td className="min-w-[140px] px-4 py-3">
                          {plan.count_status === "Draft" ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400">Not released</span>
                          ) : (
                            <>
                              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                                <span>
                                  {plan.counted_lines} / {plan.line_count} lines
                                </span>
                                <span className="tabular-nums text-blue-light-600 dark:text-blue-light-300">{progress}%</span>
                              </div>
                              <div className={cx(trackCls, "mt-1 h-1.5")}>
                                <div className={cx(barCls, "h-1.5")} style={{ width: `${progress}%` }} />
                              </div>
                            </>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {plan.variance_lines === null ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400">Hidden (blind count)</span>
                          ) : plan.variance_lines ? (
                            <>
                              <div className="font-semibold tabular-nums">
                                {formatQty(plan.variance_qty)} /{" "}
                                <span className={(plan.variance_value || 0) < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}>
                                  {formatMoney(plan.variance_value)}
                                </span>
                              </div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">{plan.variance_lines} line(s)</div>
                            </>
                          ) : (
                            <span className="text-xs text-gray-500 dark:text-gray-400">None</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">{formatPercent(plan.accuracy_percent)}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold">{plan.counters}</div>
                          {plan.open_tasks > 0 && <div className="text-xs text-amber-600 dark:text-amber-400">{plan.open_tasks} open</div>}
                        </td>
                        <td className={cx(stickyEndCls, "whitespace-nowrap px-4 py-3")}>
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
                            {plan.counters > 0 && (me?.permissions.count || me?.permissions.manage) && (
                              <Link href={`/countexecution?search=${encodeURIComponent(plan.count_number)}`} className={cx(linkBtn, "text-amber-700 dark:text-amber-300")}>
                                Tasks
                              </Link>
                            )}
                            {plan.actions.approve && (
                              <Link href={`/CCPApprovals?search=${encodeURIComponent(plan.count_number)}`} className={cx(linkBtn, "text-purple-700 dark:text-purple-300")}>
                                Approve
                              </Link>
                            )}
                            {plan.actions.post && (
                              <Link href={`/StockAdjustmentPosting?plan=${plan.cycle_count_id}`} className={cx(linkBtn, "text-emerald-700 dark:text-emerald-300")}>
                                Post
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
                      <td colSpan={COLUMNS.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                          <SearchX size={22} />
                        </div>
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

            <div className={pagerCls}>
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
                  className={pagerSelectCls}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <button type="button" disabled={page <= 1 || plans.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
                  Previous
                </button>
                <span>
                  Page {Math.min(page, totalPages)} of {totalPages}
                </span>
                <button type="button" disabled={page >= totalPages || plans.loading} onClick={() => setPage((p) => p + 1)} className={pagerBtnCls}>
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
                <StatTile label="Total plans" value={summary?.total ?? "-"} tone={STAT_BLUE} icon={ListChecks} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-1">
                  {options?.planStatuses.map((s) => (
                    <StatTile
                      key={s}
                      label={s}
                      value={summary?.byStatus[s] ?? "-"}
                      tone={planTone(s)}
                      icon={planIcon(s)}
                      active={status === s}
                      onClick={() => {
                        setStatus(s);
                        setPage(1);
                      }}
                    />
                  ))}
                </div>
                <div className="my-3 border-t border-gray-100 dark:border-gray-800" />
                <StatMeter
                  label="Avg Accuracy %"
                  value={formatPercent(summary?.avg_accuracy_percent)}
                  percent={Number(summary?.avg_accuracy_percent) || 0}
                  tone={STAT_BLUE}
                />
                <StatLine label="Total Variance Qty" value={formatQty(summary?.total_variance_qty)} tone={STAT_AMBER} />
                <StatLine label="Total Variance Value" value={formatMoney(summary?.total_variance_value)} tone={STAT_AMBER} />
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
          frequencies={options.frequencies}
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
