"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BadgeCheck, ClipboardList, Download, Hourglass, ListChecks, PauseCircle, RefreshCw, RotateCcw, Search, SearchX, ShieldCheck, X, type LucideIcon } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, NoAccess, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_AMBER, STAT_BLUE, StatLine, StatTile } from "@/components/cycle-count/StatLine";
import { ApprovalBadge, approvalTone, PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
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
  helperCls,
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
  stickyEndCls,
  stickyEndHeadCls,
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllApprovals } from "@/lib/cycleCountApi";
import type { CcApprovalPlan } from "@/types/cycleCount";
import { qtyTone } from "../RecountQueue/RecountUi";
import { HIDDEN } from "../ReconciliationVariance/ReconUi";
import ApprovalDialog from "./ApprovalDialog";
import { decisionLabel, Eligibility, hiddenNum, historyLabel, netQty, netValue, RISK_RULES, riskLabel, RiskFlags, scopeText } from "./ApprovalUi";

const COLUMNS = ["Plan", "Warehouse", "Scope", "Variance Lines", "Net Qty", "Net Value", "Risk", "Eligibility", "Approval", "Open"];
const RIGHT = new Set(["Variance Lines", "Net Qty", "Net Value"]);
const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const STATUS_ICONS: Record<string, LucideIcon> = { Pending: Hourglass, "On Hold": PauseCircle, Approved: BadgeCheck, Rejected: X };

export default function ApprovalsClient() {
  const { toast, showToast, clearToast } = useToast();

  const searchParams = useSearchParams();
  const linkSearch = (searchParams.get("search") || "").trim();
  const [searchText, setSearchText] = useState(linkSearch);
  const [search, setSearch] = useState(linkSearch);
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [active, setActive] = useState<CcApprovalPlan | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const base = useCcQuery("approval-base", async (signal) => {
    const me = (await ccApi.me(signal)).data;
    const p = me.permissions;
    if (!p.manage && !p.reconcile && !p.approve) return { me, options: null };
    return { me, options: (await ccApi.approvalOptions(signal)).data };
  });
  const baseData = base.data || base.lastData;
  const me = baseData?.me;
  const options = baseData?.options;

  const filters = useMemo(() => ({ search, warehouse_id: warehouseId, approval_status: status, risk }), [search, warehouseId, status, risk]);
  const query = useMemo(() => ({ ...filters, page, limit }), [filters, page, limit]);
  const listKey = options ? JSON.stringify(query) : null;
  const list = useCcQuery(listKey, (signal) => ccApi.approvals(query, signal));

  const shown = listKey ? list.data || list.lastData : null;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  const pickStatus = (value: string) => {
    setStatus(value);
    setPage(1);
  };

  const resetFilters = () => {
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setStatus("");
    setRisk("");
    setPage(1);
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllApprovals(filters);
      downloadCsv(
        "ccp-approvals-queue",
        ["Plan No", "Plan Type", "Count Mode", "Plan Status", "Warehouse", "Scope", "Scheduled Date", "Approval Status", "Eligible", "Eligibility Reason", "Variance Lines", "Pending Recon", "Recount Pending", "High Impact Lines", "Threshold Exceeded Lines", "Net Variance Qty", "Net Variance Value", "Adjustment Lines", "Net Adjustment Qty", "Net Adjustment Value", "Submitted By", "Submitted At", "Last Decision", "Decided By", "Decided At", "Approval Remarks"],
        all.map((p) => {
          const hide = (value: unknown) => (value === null ? HIDDEN : value);
          return [
            p.count_number, p.plan_type, p.count_mode, p.count_status, `${p.warehouse_code} • ${p.warehouse_name}`, scopeText(p), p.plan_date, p.approval_status || "",
            p.can_decide ? "Yes" : "No", p.decision_reason || "", hide(p.variance_lines), p.pending_recon_lines, hide(p.recount_pending_lines), hide(p.high_impact_lines),
            hide(p.threshold_lines), hide(p.net_variance_qty), hide(p.net_variance_value), hide(p.adjustment_lines), hide(p.net_adjustment_qty), hide(p.net_adjustment_value),
            p.submitted_by_name || "", p.submitted_at || "", p.last_decision ? historyLabel(p.last_decision) : "", p.last_decision_by_name || "", p.last_decision_at || "", p.approval_remarks || "",
          ];
        })
      );
      showToast("success", `Exported ${all.length} plan(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const noAccess = me && !options;
  const num = (value: number | undefined) => (value === undefined ? "-" : value);
  const remarksRules = (options?.decisions || []).filter((d) => d.remarks_required).map((d) => decisionLabel(d.decision));

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count • CCP Approvals" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>CCP Approvals</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">Approve plans after reconciliation completion • Enforces segregation-of-duties • Unlocks Stock Adjustment Posting.</p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1">
              <button type="button" className={btnRed} onClick={() => void exportCsv()} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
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
            <NoAccess message={`CCP Approvals needs the manage, reconcile or approve permission (you are signed in as ${me.role}).`} />
          </div>
        )}

        <div className={cx(filterBarCls, "mb-4")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelCls} htmlFor="ap-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="ap-search" className={cx(inputCls, "pl-9")} placeholder="Plan no / scope / warehouse / remarks" value={searchText} maxLength={100} onChange={(e) => setSearchText(e.target.value)} disabled={!options} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="ap-warehouse">Warehouse</label>
              <select id="ap-warehouse" className={inputCls} value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setPage(1); }} disabled={!options}>
                <option value="">All</option>
                {options?.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>{w.warehouse_code} • {w.warehouse_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="ap-status">Approval Status</label>
              <select id="ap-status" className={inputCls} value={status} onChange={(e) => pickStatus(e.target.value)} disabled={!options}>
                <option value="">All</option>
                {options?.approval_statuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="ap-risk">Risk Filter</label>
              <select id="ap-risk" className={inputCls} value={risk} onChange={(e) => { setRisk(e.target.value); setPage(1); }} disabled={!options}>
                <option value="">All</option>
                {options?.risks.map((r) => (
                  <option key={r} value={r}>{riskLabel(r)}</option>
                ))}
              </select>
            </div>
          </div>
          <p className={cx(helperCls, "mt-2")}>
            Use risk filters to focus audit-critical plans. High Impact = variance value {RISK_RULES["High Impact"]}; Threshold = variance % {RISK_RULES["Threshold Exceeded"]}. Each plan&apos;s own rules apply.
          </p>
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
                      <th key={head} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", RIGHT.has(head) && "text-right", head === "Open" && stickyEndHeadCls)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {listKey && list.loading && !rows.length && <SkeletonRows rows={5} cols={COLUMNS.length} />}
                  {!baseData && !base.error && <SkeletonRows rows={5} cols={COLUMNS.length} />}

                  {rows.map((p) => (
                    <tr key={p.cycle_count_id} className={cx(trCls, list.loading && "opacity-60")}>
                      <td className="px-2 py-3">
                        <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{p.count_number}</div>
                        <div className="max-w-[140px] text-xs text-gray-500 dark:text-gray-400">{p.plan_type} • {p.count_mode} • {formatDate(p.plan_date)}</div>
                        <div className="mt-1"><PlanStatusBadge status={p.count_status} /></div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="max-w-[100px] truncate font-semibold" title={p.warehouse_code}>{p.warehouse_code}</div>
                        <div className="line-clamp-2 max-w-[100px] text-xs text-gray-500 dark:text-gray-400" title={p.warehouse_name}>{p.warehouse_name}</div>
                      </td>
                      <td className="px-2 py-3">
                        <div className="whitespace-nowrap text-xs font-semibold">{scopeKindLabel(p.scope_kind)}</div>
                        {p.scope_summary && <div className="line-clamp-2 max-w-[130px] break-all text-xs text-gray-600 dark:text-gray-300" title={p.scope_summary}>{p.scope_summary}</div>}
                        <div className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">SKU Count: {p.sku_count}</div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{hiddenNum(p.variance_lines)}</td>
                      <td className={cx("whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums", qtyTone(p.net_variance_qty))}>{netQty(p)}</td>
                      <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{netValue(p)}</td>
                      <td className="px-2 py-3"><RiskFlags plan={p} /></td>
                      <td className="max-w-[140px] px-2 py-3"><Eligibility plan={p} /></td>
                      <td className="px-2 py-3">
                        <ApprovalBadge status={p.approval_status} bare />
                        <div className="mt-1 max-w-[130px] truncate text-xs text-gray-500 dark:text-gray-400" title={p.last_decision_by_name || p.submitted_by_name || ""}>
                          {p.last_decision_by_name ? `By ${p.last_decision_by_name}` : `Submitted by ${p.submitted_by_name || "-"}`}
                        </div>
                        <div className="max-w-[120px] text-xs text-gray-500 dark:text-gray-400">{formatDateTime(p.last_decision_at || p.submitted_at)}</div>
                        {p.approval_status === "Approved" && (
                          <Link href={`/StockAdjustmentPosting?plan=${p.cycle_count_id}`} className={cx(linkBtn, "mt-1 text-xs text-emerald-700 dark:text-emerald-300")}>
                            Posting
                          </Link>
                        )}
                      </td>
                      <td className={cx(stickyEndCls, "px-2 py-3")}>
                        <button type="button" className={cx(linkBtn, "text-blue-light-600 dark:text-blue-light-300")} onClick={() => setActive(p)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}

                  {listKey && !list.loading && !list.error && rows.length === 0 && (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                          <SearchX size={22} />
                        </div>
                        No plans found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className={pagerCls}>
              <div className="text-gray-500 dark:text-gray-300">
                {paging && paging.total > 0 ? `Showing ${(paging.page - 1) * paging.limit + 1} to ${Math.min(paging.page * paging.limit, paging.total)} of ${paging.total} entries` : "Showing 0 entries"}
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <label htmlFor="ap-limit">Records per page:</label>
                <select id="ap-limit" value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }} className={pagerSelectCls}>
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <button type="button" disabled={page <= 1 || list.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
                  Previous
                </button>
                <span>Page {Math.min(page, totalPages)} of {totalPages}</span>
                <button type="button" disabled={page >= totalPages || list.loading} onClick={() => setPage((p) => p + 1)} className={pagerBtnCls}>
                  Next
                </button>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-xs text-gray-700 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-300">
              <span className="font-semibold">Eligibility logic:</span> the plan is reconciled and Pending Approval, you hold the approve permission, and you did not count in it.
            </div>
          </div>

          <div className="min-w-0 space-y-4 2xl:col-span-3">
            <div className={asideCardCls}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats • CCP Approvals</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <div className="mt-4 space-y-3 text-sm dark:text-gray-200">
                <StatTile label="Plans (Filtered)" value={num(summary?.total)} tone={STAT_BLUE} icon={ListChecks} active={!status} onClick={() => pickStatus("")} />
                <StatLine label="Eligible Now" value={num(summary?.eligible_now)} tone={approvalTone("Approved")} />
                <StatLine label="High Impact" value={num(summary?.high_impact)} tone={STAT_AMBER} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-1">
                  {(options?.approval_statuses || []).map((s) => (
                    <StatTile key={s} label={s} value={summary?.byStatus[s] ?? "-"} tone={approvalTone(s)} icon={STATUS_ICONS[s] || ClipboardList} active={status === s} onClick={() => pickStatus(status === s ? "" : s)} />
                  ))}
                </div>
              </div>
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Note:</span> Stats cover the filtered plans.
              </div>
            </div>

            <div className={asideCardCls}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Approval Controls</h3>
                <span className="h-2 w-2 rounded-full bg-blue-light-500" />
              </div>
              <div className="mt-3 space-y-3 text-sm">
                <div>
                  <label className={labelCls} htmlFor="ap-me">Approver (signed-in user)</label>
                  <input id="ap-me" className={inputCls} value={me ? `${me.name} • ${me.role}` : ""} readOnly disabled />
                  <div className={cx(helperCls, "mt-1")}>
                    {options ? (options.can_approve ? "You hold the approve permission." : "View only: your role does not hold the approve permission.") : "-"}
                  </div>
                </div>
                <div>
                  <div className={labelCls}>Who can approve</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(options?.approver_roles || []).map((r) => (
                      <span key={r} className="inline-flex items-center gap-1 rounded-full bg-blue-light-50 px-2.5 py-1 text-xs font-semibold text-blue-light-700 ring-1 ring-inset ring-current/15 dark:bg-blue-light-500/15 dark:text-blue-light-300">
                        <ShieldCheck size={12} /> {r}
                      </span>
                    ))}
                    {options && options.approver_roles.length === 0 && <span className={helperCls}>No role holds the approve permission.</span>}
                  </div>
                  <div className={cx(helperCls, "mt-1")}>Roles with the approve permission in Settings → Permissions.</div>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-xs text-gray-600 dark:text-gray-300">
                  <li>The approver must not be a counter of the plan.</li>
                  {remarksRules.length > 0 && <li>{remarksRules.join(" and ")} need remarks.</li>}
                  <li>Reject sends the plan back to In Progress for recount / reconciliation.</li>
                </ul>
                <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Note:</span> This module approves the plan (control layer). Posting is handled in <span className="font-semibold">Stock Adjustment Posting</span>.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {active && me && options && (
        <ApprovalDialog
          row={active}
          me={me}
          decisions={options.decisions}
          onDone={(message) => {
            setActive(null);
            showToast("success", message);
            list.reload();
          }}
          onClose={() => setActive(null)}
        />
      )}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
