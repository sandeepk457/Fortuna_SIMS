"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, Inbox, Layers, Search } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_AMBER, STAT_BLUE, StatLine, StatMeter, StatTile } from "@/components/cycle-count/StatLine";
import { AssignStatusBadge, PlanStatusBadge, planIcon, planTone } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcBase, useCcQuery } from "@/components/cycle-count/useCcData";
import {
  actionsCls,
  asideCardCls,
  btnRed,
  countTypeLabel,
  cx,
  filterBarCls,
  formatDate,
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
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllPlans } from "@/lib/cycleCountApi";
import type { CcPlanListRow } from "@/types/cycleCount";
import AssignmentDialog from "./AssignmentDialog";

const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const LINK_SEARCH_LIMIT = 100;
const COLUMNS = ["Plan No", "Warehouse", "Type", "Scope", "Scheduled", "Status", "Assign Status", "SKUs", "Actions"];

const findPlanRow = async (id: string, signal: AbortSignal) => {
  const plan = await ccApi.plan(id, signal);
  const list = await ccApi.plans({ search: plan.data.count_number, limit: LINK_SEARCH_LIMIT }, signal);
  return list.data.find((row) => row.cycle_count_id === id) || null;
};

export default function CCPAssignmentClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const linkId = searchParams.get("id");
  const base = useCcBase();
  const { toast, showToast, clearToast } = useToast();

  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [picked, setPicked] = useState<CcPlanListRow | null>(null);
  const [dismissedLink, setDismissedLink] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const filters = useMemo(() => ({ search, warehouse_id: warehouseId, status }), [search, warehouseId, status]);
  const query = useMemo(() => ({ ...filters, page, limit }), [filters, page, limit]);
  const plans = useCcQuery(base.data ? JSON.stringify(query) : null, (signal) => ccApi.plans(query, signal));
  const openLink = linkId && linkId !== dismissedLink ? linkId : null;
  const linked = useCcQuery(base.data && openLink ? `link|${openLink}` : null, (signal) => findPlanRow(openLink || "", signal));

  const me = base.data?.me;
  const options = base.data?.options;
  const shown = plans.data || plans.lastData;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);
  const linkedRow = openLink ? [linked.data, linked.lastData].find((row) => row?.cycle_count_id === openLink) || null : null;
  const active = picked || linkedRow;
  const activeRow = active ? rows.find((row) => row.cycle_count_id === active.cycle_count_id) || active : null;
  const activeId = activeRow?.cycle_count_id ?? null;
  const openIdRef = useRef<string | null>(null);

  useEffect(() => {
    openIdRef.current = activeId;
  }, [activeId]);

  const changeFilter = (setter: (value: string) => void) => (event: React.ChangeEvent<HTMLSelectElement>) => {
    setter(event.target.value);
    setPage(1);
  };

  const closeDialog = () => {
    setPicked(null);
    if (linkId) {
      setDismissedLink(linkId);
      router.replace("/CCPAssignment");
    }
  };

  const handleSaved = (planId: string, message: string) => {
    showToast("success", message);
    plans.reload();
    if (openIdRef.current === planId) closeDialog();
  };

  const handleChanged = () => {
    plans.reload();
    if (openLink) linked.reload();
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllPlans(filters);
      downloadCsv(
        "ccp-assignment",
        ["Plan No", "Plan Type", "Warehouse", "Scheduled Date", "Status", "Scope Type", "Scope Summary", "SKU Count", "Assigned Users"],
        all.map((plan) => [
          plan.count_number,
          countTypeLabel(plan.count_type),
          `${plan.warehouse_code} - ${plan.warehouse_name}`,
          plan.plan_date,
          plan.count_status,
          scopeKindLabel(plan.scope_kind),
          scopeSummary(plan),
          plan.sku_count,
          (plan.assigned_user_names || []).join("|"),
        ])
      );
      showToast("success", `Exported ${all.length} plan(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count Assignment" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>CCP Assignment</h2>
            <p className="text-sm text-gray-500 dark:text-gray-300">Assign users to Count Plans.</p>
          </div>

          <div className={actionsCls}>
            <button type="button" className={btnRed} onClick={exportCsv} disabled={exporting || !rows.length}>
              <Download size={16} /> {exporting ? "Exporting..." : "Export to CSV"}
            </button>
          </div>
        </div>

        {base.error && (
          <div className="mb-4">
            <ErrorBanner message={base.error} onRetry={base.reload} />
          </div>
        )}
        {linked.error && (
          <div className="mb-4">
            <ErrorBanner message={linked.error} onRetry={linked.reload} />
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <div className={cx(filterBarCls, "mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12")}>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className={labelCls} htmlFor="ccp-search">Search</label>
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    id="ccp-search"
                    className={cx(inputCls, "pl-9")}
                    placeholder="Search Plan No / Warehouse / Type / Scope / Assigned"
                    maxLength={100}
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                  />
                </div>
              </div>

              <div className="lg:col-span-4">
                <label className={labelCls} htmlFor="ccp-warehouse">Warehouse</label>
                <select id="ccp-warehouse" className={inputCls} value={warehouseId} onChange={changeFilter(setWarehouseId)}>
                  <option value="">All</option>
                  {base.data?.warehouses.map((w) => (
                    <option key={w.warehouse_id} value={w.warehouse_id}>
                      {w.warehouse_code} • {w.warehouse_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-4">
                <label className={labelCls} htmlFor="ccp-status">Status</label>
                <select id="ccp-status" className={inputCls} value={status} onChange={changeFilter(setStatus)}>
                  <option value="">All</option>
                  {options?.planStatuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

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
                      <th key={head} className={cx(thCls, "text-gray-800 dark:text-gray-100", head === "Actions" && stickyEndHeadCls)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody className="text-gray-700 dark:text-gray-200">
                  {(plans.loading || (!base.data && !base.error)) && !rows.length && <SkeletonRows rows={5} cols={COLUMNS.length} />}

                  {rows.map((plan) => {
                    const scope = scopeSummary(plan);
                    return (
                      <tr key={plan.cycle_count_id} className={cx(trCls, plans.loading && "opacity-60")}>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold text-blue-light-600 dark:text-blue-light-300">{plan.count_number}</div>
                          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">by {plan.created_by_name || "-"}</div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{plan.warehouse_code}</div>
                          <div className="mt-1 max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400" title={plan.warehouse_name}>
                            {plan.warehouse_name}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-semibold text-gray-800 dark:text-white/90">{countTypeLabel(plan.count_type)}</div>
                          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{plan.count_mode} Count</div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{scopeKindLabel(plan.scope_kind)}</div>
                          <div className="mt-1 max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400" title={scope}>
                            {scope}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3">{formatDate(plan.plan_date)}</td>

                        <td className="px-4 py-3">
                          <PlanStatusBadge status={plan.count_status} />
                        </td>

                        <td className="px-4 py-3">
                          <AssignStatusBadge status={plan.assign_status} />
                        </td>

                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-gray-800 dark:text-white/90">{plan.sku_count ?? "-"}</td>

                        <td className={cx(stickyEndCls, "whitespace-nowrap px-4 py-3")}>
                          <button type="button" className={cx(linkBtn, "text-sm text-blue-light-600 dark:text-blue-light-300")} onClick={() => setPicked(plan)} disabled={!me}>
                            {plan.actions.assign ? "Assign" : "View"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {!plans.loading && !plans.error && base.data && rows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-gray-500 dark:text-gray-400">
                        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                          <Inbox size={22} />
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
                  : "Showing 0 to 0 of 0 entries"}
              </div>

              <div className="flex items-center gap-2 dark:text-gray-200">
                <label htmlFor="ccp-limit">Records per page:</label>
                <select
                  id="ccp-limit"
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

              <div className="flex gap-2 dark:text-gray-200">
                <button
                  type="button"
                  disabled={page <= 1 || plans.loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={pagerBtnCls}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || plans.loading}
                  onClick={() => setPage((p) => p + 1)}
                  className={pagerBtnCls}
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          <div className="min-w-0">
            <div className={cx(asideCardCls, "2xl:sticky 2xl:top-24")}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>

              <div className="mt-4 space-y-3 text-sm">
                <StatTile label="Total Records" value={paging?.total ?? "-"} tone={STAT_BLUE} icon={Layers} />
                <div className="my-3 border-t border-gray-100 dark:border-gray-800" />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-1">
                  {options?.planStatuses.map((s) => (
                    <StatTile
                      key={s}
                      label={s}
                      value={summary ? (status && status !== s ? 0 : summary.byStatus[s]) : "-"}
                      tone={planTone(s)}
                      icon={planIcon(s)}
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

                <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Tip:</span> Filters apply to stats + export.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {activeRow && me && (
        <AssignmentDialog
          key={activeRow.cycle_count_id}
          plan={activeRow}
          me={me}
          onClose={closeDialog}
          onSaved={handleSaved}
          onChanged={handleChanged}
          notify={showToast}
        />
      )}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
