"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookCheck, CircleSlash, ClipboardList, Download, ListChecks, RefreshCw, RotateCcw, Search, SearchX, Send, TriangleAlert, Undo2, type LucideIcon } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, NoAccess, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_BLUE, StatLine, StatTile } from "@/components/cycle-count/StatLine";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  asideCardCls,
  btnBlue,
  btnGhost,
  btnOutline,
  btnRed,
  cx,
  filterBarCls,
  formatDateTime,
  formatMoney,
  formatQty,
  helperCls,
  inputCls,
  labelCls,
  pageCardCls,
  pageCls,
  pageTitleCls,
  pagerBtnCls,
  pagerCls,
  pagerSelectCls,
  tableWrapCls,
  thCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllPostingLines } from "@/lib/cycleCountApi";
import type { CcPostLine } from "@/types/cycleCount";
import { qtyTone, signedQty } from "../RecountQueue/RecountUi";
import { Flag } from "../ReconciliationVariance/ReconUi";
import BatchDialog from "./BatchDialog";
import { adjText, BatchLink, batchStatus, PostStatusBadge, postedText, postTone } from "./PostingUi";

const COLUMNS = ["Select", "Plan / Scope", "Item", "System", "Final", "Variance", "Adjustment", "Adj Qty", "Value", "Post", "Reference"];
const RIGHT = new Set(["System", "Final", "Variance", "Adj Qty", "Value"]);
const PAGE_SIZES = [10, 25, 50, 100];
const BATCH_LIMIT = 6;
const SEARCH_DELAY_MS = 400;
const STATUS_ICONS: Record<string, LucideIcon> = { Ready: Send, Posted: BookCheck, Failed: TriangleAlert, Skipped: CircleSlash, Reversed: Undo2 };

type PostResult = { plan_no: string; ok: boolean; text: string };

export default function PostingClient() {
  const { toast, showToast, clearToast } = useToast();

  const searchParams = useSearchParams();
  const linkSearch = (searchParams.get("search") || "").trim();
  const [searchText, setSearchText] = useState(linkSearch);
  const [search, setSearch] = useState(linkSearch);
  const [warehouseId, setWarehouseId] = useState("");
  const [planId, setPlanId] = useState((searchParams.get("plan") || "").trim());
  const [status, setStatus] = useState("");
  const [onlyAdjust, setOnlyAdjust] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [batchPage, setBatchPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmPost, setConfirmPost] = useState(false);
  const [posting, setPosting] = useState(false);
  const [results, setResults] = useState<PostResult[]>([]);
  const [activeBatch, setActiveBatch] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const base = useCcQuery("posting-base", async (signal) => {
    const me = (await ccApi.me(signal)).data;
    const p = me.permissions;
    if (!p.manage && !p.reconcile && !p.approve && !p.post) return { me, options: null };
    return { me, options: (await ccApi.postingOptions(signal)).data };
  });
  const baseData = base.data || base.lastData;
  const me = baseData?.me;
  const options = baseData?.options;
  const canPost = Boolean(options?.can_post);

  const filters = useMemo(
    () => ({ search, warehouse_id: warehouseId, plan_id: planId, post_status: status, only_adjust: onlyAdjust ? "true" : "" }),
    [search, warehouseId, planId, status, onlyAdjust]
  );
  const query = useMemo(() => ({ ...filters, page, limit }), [filters, page, limit]);
  const listKey = options ? JSON.stringify(query) : null;
  const list = useCcQuery(listKey, (signal) => ccApi.postingLines(query, signal));

  const batchQuery = useMemo(() => ({ warehouse_id: warehouseId, plan_id: planId, page: batchPage, limit: BATCH_LIMIT }), [warehouseId, planId, batchPage]);
  const batches = useCcQuery(options ? `post-batches-${JSON.stringify(batchQuery)}` : null, (signal) => ccApi.postingBatches(batchQuery, signal));
  const batchData = batches.data || batches.lastData;
  const batchPages = Math.max(batchData?.pagination.totalPages || 1, 1);

  const shown = listKey ? list.data || list.lastData : null;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  const planMap = useMemo(() => new Map((options?.plans || []).map((p) => [p.plan_id, p])), [options]);
  const whCode = useMemo(() => new Map((options?.warehouses || []).map((w) => [w.warehouse_id, w.warehouse_code])), [options]);
  const inactive = (options?.warehouses || []).filter((w) => !w.is_active);
  const filterPlan = planId ? planMap.get(planId) : undefined;
  const selectedPlans = selected.map((id) => planMap.get(id)).filter((p) => p !== undefined);
  const tickable = (l: CcPostLine) => canPost && l.plan_can_post;
  const pagePlans = [...new Set(rows.filter(tickable).map((l) => l.plan_id))];
  const allPageTicked = pagePlans.length > 0 && pagePlans.every((id) => selected.includes(id));

  const blockedReason = (l: CcPostLine) => {
    if (l.plan_status !== "Approved") return "Plan already posted.";
    const failed = planMap.get(l.plan_id)?.failed_lines || 0;
    return `Plan cannot be posted: ${failed || "a"} Failed line(s). Fix the Failed line first.`;
  };

  const resetPage = () => setPage(1);

  const togglePlan = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const togglePage = (checked: boolean) =>
    setSelected((prev) => (checked ? [...new Set([...prev, ...pagePlans])] : prev.filter((id) => !pagePlans.includes(id))));

  const pickStatus = (value: string) => {
    setStatus(value);
    resetPage();
  };

  const resetFilters = () => {
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setPlanId("");
    setStatus("");
    setOnlyAdjust(false);
    setPage(1);
    setBatchPage(1);
  };

  const refreshAll = () => {
    base.reload();
    list.reload();
    batches.reload();
  };

  const startPost = () => {
    if (!selected.length) {
      showToast("error", "Tick at least one line of an Approved plan to post.");
      return;
    }
    setConfirmPost(true);
  };

  const postSelected = async () => {
    setPosting(true);
    const out: PostResult[] = [];
    for (const id of selected) {
      const planNo = planMap.get(id)?.plan_no || id;
      try {
        const result = await ccApi.postPlan(id);
        out.push({ plan_no: planNo, ok: true, text: result.message });
      } catch (error) {
        out.push({ plan_no: planNo, ok: false, text: errorMessage(error) });
      }
      setResults([...out]);
    }
    const failed = out.filter((r) => !r.ok).length;
    setPosting(false);
    setConfirmPost(false);
    setSelected([]);
    showToast(failed ? "error" : "success", failed ? `${out.length - failed} of ${out.length} plan(s) posted; ${failed} not posted. See Posting Results.` : `${out.length} plan(s) posted. See Posting Results.`);
    refreshAll();
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllPostingLines(filters);
      downloadCsv(
        "stock-adjustment-posting",
        ["Plan No", "Plan Type", "Plan Status", "Warehouse", "Scope Ref", "Item Code", "Item", "UOM", "Batch", "System Qty", "Final Count", "Variance Qty", "Recon Action", "Adjustment Type", "Adjustment Qty", "Line Value", "Bin Stock Now", "Post Status", "Failed Reason", "Batch No", "Reversal Batch No", "Posted By", "Posted At", "Reference"],
        all.map((l) => [
          l.plan_no, l.plan_type, l.plan_status, `${l.warehouse_code} • ${l.warehouse_name}`, l.scope_ref, l.item_code, l.item_name, l.uom || "", l.batch_number || "", l.system_qty, l.final_qty ?? "",
          l.variance_qty ?? "", l.reconciliation_action || "", l.adjustment_type || "", l.adjustment_qty, l.line_value, l.current_qty ?? "", l.post_status, l.failed_reason || "", l.post_batch_no || "",
          l.reversal_batch_no || "", l.posted_by_name || "", l.posted_at || "", l.reference,
        ])
      );
      showToast("success", `Exported ${all.length} line(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const noAccess = me && !options;
  const num = (value: number | undefined) => (value === undefined ? "-" : value);
  const heads = canPost ? COLUMNS : COLUMNS.slice(1);

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count • Stock Adjustment Posting" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>Stock Adjustment Posting</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">
              Creates <span className="font-semibold">1 batch header per plan</span> + multiple lines. Posting is immutable (reversal via new adjustment).
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1">
              <button type="button" className={btnBlue} onClick={() => void exportCsv()} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
              </button>
              {canPost && (
                <button type="button" className={btnRed} onClick={startPost} disabled={posting}>
                  <Send size={16} /> Post Selected
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={btnGhost} onClick={refreshAll} disabled={!options} aria-label="Refresh" title="Refresh">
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
            <NoAccess message={`Stock Adjustment Posting needs the manage, reconcile, approve or post permission (you are signed in as ${me.role}).`} />
          </div>
        )}

        <div className={cx(filterBarCls, "mb-4")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="sp-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="sp-search" className={cx(inputCls, "pl-9")} placeholder="Plan / Item / BIN / Ref / Description" value={searchText} maxLength={100} onChange={(e) => setSearchText(e.target.value)} disabled={!options} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="sp-warehouse">Warehouse</label>
              <select id="sp-warehouse" className={inputCls} value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); resetPage(); setBatchPage(1); }} disabled={!options}>
                <option value="">All</option>
                {options?.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>{w.warehouse_code} • {w.warehouse_name}{w.is_active ? "" : " (Inactive)"}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="sp-plan">Plan</label>
              <select id="sp-plan" className={inputCls} value={planId} onChange={(e) => { setPlanId(e.target.value); resetPage(); setBatchPage(1); }} disabled={!options}>
                <option value="">All</option>
                {options?.plans.map((p) => (
                  <option key={p.plan_id} value={p.plan_id}>{p.plan_no} • {whCode.get(p.warehouse_id) || "-"} • {p.plan_status}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="sp-status">Post Status</label>
              <select id="sp-status" className={inputCls} value={status} onChange={(e) => pickStatus(e.target.value)} disabled={!options}>
                <option value="">All</option>
                {options?.post_statuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <label htmlFor="sp-only-adjust" className="inline-flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
              <input id="sp-only-adjust" type="checkbox" className="size-4 accent-blue-light-500" checked={onlyAdjust} onChange={(e) => { setOnlyAdjust(e.target.checked); resetPage(); }} disabled={!options} />
              Show only “Adjust Stock” lines
            </label>
            <div className={helperCls}>
              Ticking a line ticks its <span className="font-semibold">whole plan</span>: a plan posts all its Ready lines together, only when it has no Failed line.
            </div>
          </div>
        </div>

        {filterPlan && filterPlan.failed_lines > 0 && filterPlan.plan_status === "Approved" && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            {filterPlan.plan_no} cannot be posted: {filterPlan.failed_lines} Failed line(s). See the reason on the Failed line.
          </div>
        )}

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
                    {heads.map((head) => (
                      <th key={head} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", RIGHT.has(head) && "text-right")}>
                        {head === "Select" ? (
                          <label className="inline-flex cursor-pointer items-center gap-1.5">
                            <input type="checkbox" aria-label="Select all plans on this page" className="size-4 accent-brand-500" checked={allPageTicked} disabled={!pagePlans.length || posting} onChange={(e) => togglePage(e.target.checked)} />
                            Select
                          </label>
                        ) : (
                          head
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {listKey && list.loading && !rows.length && <SkeletonRows rows={5} cols={heads.length} />}
                  {!baseData && !base.error && <SkeletonRows rows={5} cols={heads.length} />}

                  {rows.map((l) => {
                    const ticked = selected.includes(l.plan_id);
                    const variance = l.variance_qty ?? 0;
                    return (
                      <tr key={l.line_id} className={cx(trCls, ticked && "bg-blue-light-25! dark:bg-blue-light-500/10!", list.loading && "opacity-60")}>
                        {canPost && (
                          <td className="px-2 py-3 align-top">
                            <input
                              type="checkbox"
                              className="size-4 accent-brand-500"
                              aria-label={`Select plan ${l.plan_no}`}
                              title={tickable(l) ? `Tick to post the whole plan ${l.plan_no}` : blockedReason(l)}
                              checked={ticked}
                              disabled={!tickable(l) || posting}
                              onChange={() => togglePlan(l.plan_id)}
                            />
                            {!l.plan_can_post && l.plan_status === "Approved" && <div className="mt-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300" title={blockedReason(l)}>Blocked</div>}
                            {!l.warehouse_active && <div className="mt-1"><Flag text="WH Inactive" tone="amber" /></div>}
                          </td>
                        )}
                        <td className="px-2 py-3">
                          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.plan_no}</div>
                          <div className="line-clamp-2 max-w-44 break-all text-xs text-gray-500 dark:text-gray-400" title={`${l.warehouse_code} • ${l.scope_ref}`}>{l.warehouse_code} • {l.scope_ref}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {l.reconciliation_action && <Flag text={l.reconciliation_action} tone={l.reconciliation_action === "Reject" ? "gray" : "blue"} />}
                            {l.approval_status && <Flag text={l.approval_status} tone="green" />}
                          </div>
                        </td>
                        <td className="px-2 py-3">
                          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.item_code}</div>
                          <div className="max-w-32 truncate text-xs text-gray-500 dark:text-gray-400" title={l.item_name}>{l.item_name}</div>
                          <div className="max-w-32 truncate text-xs text-gray-500 dark:text-gray-400">{l.uom || "-"}{l.batch_number ? ` • ${l.batch_number}` : ""}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.system_qty)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.final_qty)}</td>
                        <td className="px-2 py-3 text-right">
                          <div className={cx("whitespace-nowrap font-semibold tabular-nums", qtyTone(l.variance_qty))}>{signedQty(l.variance_qty, "-")}</div>
                          <div className="mt-1">
                            <Flag text={variance === 0 ? "0" : variance < 0 ? "Decrease" : "Increase"} tone={variance === 0 ? "gray" : variance < 0 ? "red" : "green"} />
                          </div>
                        </td>
                        <td className="px-2 py-3">
                          <Flag text={l.adjustment_type ? `Adj ${l.adjustment_type}` : "No Adj"} tone={l.adjustment_type === "IN" ? "green" : l.adjustment_type === "OUT" ? "red" : "gray"} />
                          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{adjText(l.adjustment_type)}</div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.adjustment_qty)}</td>
                        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatMoney(l.line_value)}</td>
                        <td className="px-2 py-3">
                          <PostStatusBadge status={l.post_status} />
                          {(l.post_status === "Posted" || l.post_status === "Reversed") && (
                            <div className="mt-1 max-w-32 text-xs text-gray-500 dark:text-gray-400">
                              {l.post_batch_id && l.post_batch_no ? <BatchLink no={l.post_batch_no} onOpen={() => setActiveBatch(l.post_batch_id)} /> : <span>No batch no</span>}
                              <div className="truncate" title={postedText(l)}>{postedText(l)}</div>
                            </div>
                          )}
                          {l.post_status === "Reversed" && l.reversal_batch_id && l.reversal_batch_no && (
                            <div className="text-xs text-amber-700 dark:text-amber-300">
                              by <BatchLink no={l.reversal_batch_no} onOpen={() => setActiveBatch(l.reversal_batch_id)} />
                            </div>
                          )}
                          {l.post_status === "Failed" && l.failed_reason && <div className="mt-1 line-clamp-3 max-w-32 text-xs text-rose-600 dark:text-rose-400" title={l.failed_reason}>{l.failed_reason}</div>}
                        </td>
                        <td className="px-2 py-3">
                          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.reference}</div>
                          {l.post_status !== "Posted" && l.post_status !== "Reversed" && l.adjustment_type && (
                            <div className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">Stock now {formatQty(l.current_qty)}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {listKey && !list.loading && !list.error && rows.length === 0 && (
                    <tr>
                      <td colSpan={heads.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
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
                {paging && paging.total > 0 ? `Showing ${(paging.page - 1) * paging.limit + 1} to ${Math.min(paging.page * paging.limit, paging.total)} of ${paging.total} entries` : "Showing 0 entries"}
              </div>
              <div className="flex items-center gap-2 dark:text-gray-200">
                <label htmlFor="sp-limit">Records per page:</label>
                <select id="sp-limit" value={limit} onChange={(e) => { setLimit(Number(e.target.value)); resetPage(); }} className={pagerSelectCls}>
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
              <span className="font-semibold">Batch Rule:</span> 1 batch per plan; its lines are the approved variance lines that change stock (Adj IN / Adj OUT). A plan with no stock change is marked Posted without a batch.
              <br />
              <span className="font-semibold">Posting:</span> Immutable. Reversal only via new adjustment (Admin role).
            </div>
          </div>

          <div className="min-w-0 space-y-4 2xl:col-span-3">
            <div className={asideCardCls}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats • Posting</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <div className="mt-4 space-y-3 text-sm dark:text-gray-200">
                <StatTile label="Total Lines" value={num(summary?.total)} tone={STAT_BLUE} icon={ListChecks} active={!status} onClick={() => pickStatus("")} />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5 2xl:grid-cols-1">
                  {(options?.post_statuses || []).map((s) => (
                    <StatTile key={s} label={s} value={summary?.byStatus[s] ?? "-"} tone={postTone(s)} icon={STATUS_ICONS[s] || ClipboardList} active={status === s} onClick={() => pickStatus(status === s ? "" : s)} />
                  ))}
                </div>
                <StatLine label="Plans Ready to Post" value={num(summary?.plans_ready)} tone={postTone("Ready")} />
                <div className="my-3 border-t border-gray-100 dark:border-gray-800" />
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 dark:text-gray-300">Net Qty to Post</span>
                  <span className={cx("font-semibold tabular-nums", qtyTone(summary?.net_qty_to_post ?? null))}>{summary ? signedQty(summary.net_qty_to_post, "-") : "-"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 dark:text-gray-300">Net Value to Post</span>
                  <span className="font-semibold tabular-nums text-gray-900 dark:text-white/90">{summary ? formatMoney(summary.net_value_to_post) : "-"}</span>
                </div>

                {inactive.length > 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                    <span className="font-semibold">Warning:</span> {inactive.map((w) => w.warehouse_code).join(", ")} not Active: their plans cannot be posted.
                  </div>
                ) : (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                    <span className="font-semibold">Note:</span> Stats cover the filtered lines. Only Approved plans in Active warehouses can be posted.
                  </div>
                )}

                {canPost && (
                  <>
                    <div className="rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-700 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-300">
                      <div className="mb-1 font-semibold">Selected</div>
                      <div className="text-gray-600 dark:text-gray-400">{selectedPlans.length} plan(s) • {selectedPlans.reduce((s, p) => s + p.ready_lines, 0)} Ready line(s)</div>
                      {selectedPlans.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {selectedPlans.map((p) => (
                            <li key={p.plan_id} className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{p.plan_no}</span>
                              <span className="text-gray-500 dark:text-gray-400">{p.ready_lines > 0 ? `${p.ready_lines} Ready line(s)` : "No stock change"}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <button type="button" className={cx(btnRed, "w-full")} onClick={startPost} disabled={posting}>
                      <Send size={16} /> {posting ? "Posting..." : "Post Selected"}
                    </button>
                    <button type="button" className={cx(btnOutline, "w-full")} onClick={() => setSelected([])} disabled={posting || !selected.length}>
                      Clear Selection
                    </button>
                  </>
                )}
              </div>
            </div>

            {results.length > 0 && (
              <div className={asideCardCls}>
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-gray-800 dark:text-white">Posting Results</h3>
                  <button type="button" className={btnGhost} onClick={() => setResults([])} disabled={posting}>
                    Dismiss
                  </button>
                </div>
                <ul className="mt-3 space-y-2 text-sm">
                  {results.map((r) => (
                    <li key={r.plan_no} className={cx("rounded-xl border p-3 text-xs", r.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300" : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300")}>
                      <div className="font-semibold">{r.plan_no} • {r.ok ? "Posted" : "Not posted"}</div>
                      <div className="mt-0.5 break-words">{r.text}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className={asideCardCls}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Latest Posted Batches</h3>
                <span className="h-2 w-2 rounded-full bg-blue-light-500" />
              </div>
              <div className="mt-3 space-y-2">
                {batches.error && <ErrorBanner message={batches.error} onRetry={batches.reload} />}
                {!batchData && !batches.error && options && <div className="h-24 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
                {batchData && batchData.data.length === 0 && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                    No batches yet. Post selected plans to create batch headers.
                  </div>
                )}
                {batchData?.data.map((b) => (
                  <button
                    key={b.batch_id}
                    type="button"
                    onClick={() => setActiveBatch(b.batch_id)}
                    className="w-full rounded-xl border border-gray-200 bg-white/80 p-3 text-left transition-[border-color,box-shadow] duration-200 hover:border-blue-light-300 hover:shadow-[0_10px_22px_-14px_rgba(0,95,153,0.55)]! dark:border-gray-800 dark:bg-white/[0.02] dark:hover:border-blue-light-500/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-gray-900 dark:text-white/90">{b.batch_no}</div>
                        <div className="truncate text-xs text-gray-500 dark:text-gray-400">{b.plan_no} • {b.warehouse_code} • {formatDateTime(b.posted_at)}</div>
                      </div>
                      <PostStatusBadge status={batchStatus(b)} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-gray-600 dark:text-gray-300">
                      <span>Lines: <span className="font-semibold">{b.line_count}</span></span>
                      <span>Net: <span className="font-semibold">{formatMoney(b.net_value)}</span></span>
                    </div>
                  </button>
                ))}
                {batchPages > 1 && (
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs dark:text-gray-200">
                    <button type="button" className={pagerBtnCls} disabled={batchPage <= 1 || batches.loading} onClick={() => setBatchPage((p) => Math.max(1, p - 1))}>
                      Newer
                    </button>
                    <span>{Math.min(batchPage, batchPages)} / {batchPages}</span>
                    <button type="button" className={pagerBtnCls} disabled={batchPage >= batchPages || batches.loading} onClick={() => setBatchPage((p) => p + 1)}>
                      Older
                    </button>
                  </div>
                )}
                <div className={cx(helperCls, "mt-2")}>Click a batch to preview header + lines.</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmPost}
        title="Post stock adjustments"
        message={
          <div className="space-y-2">
            <p>Posts {selectedPlans.length} plan(s), one at a time. Each plan posts all its Ready lines as one batch and becomes Posted. Bin stock changes now.</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {selectedPlans.map((p) => (
                <li key={p.plan_id}>
                  <span className="font-semibold">{p.plan_no}</span> • {p.ready_lines > 0 ? `${p.ready_lines} Ready line(s)` : "no stock change: marked Posted without a batch"}
                </li>
              ))}
            </ul>
          </div>
        }
        confirmLabel="Post"
        tone="red"
        busy={posting}
        onConfirm={() => void postSelected()}
        onClose={() => setConfirmPost(false)}
      />

      {activeBatch && (
        <BatchDialog
          key={activeBatch}
          batchId={activeBatch}
          onOpenBatch={setActiveBatch}
          onReversed={(message) => {
            showToast("success", message);
            refreshAll();
          }}
          onClose={() => setActiveBatch(null)}
        />
      )}

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
