"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BadgeCheck, ClipboardList, Download, Hourglass, ListChecks, Lock, Minus, RefreshCw, RotateCcw, Save, Scale, Search, SearchX, Timer, X, type LucideIcon } from "lucide-react";
import PageBreadcrumb from "@/components/common/PageBreadCrumb";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { downloadCsv } from "@/components/cycle-count/csv";
import { ErrorBanner, NoAccess, SkeletonRows } from "@/components/cycle-count/PageState";
import { STAT_AMBER, STAT_BLUE, StatLine, StatTile } from "@/components/cycle-count/StatLine";
import { PlanStatusBadge, QueueStatusBadge, queueTone } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  asideCardCls,
  btnBlue,
  btnGhost,
  btnOutline,
  btnRed,
  cx,
  errorTextCls,
  filterBarCls,
  formatDate,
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
  segIdleCls,
  segOnCls,
  stickyEndCls,
  stickyEndHeadCls,
  switchCls,
  tableWrapCls,
  thCls,
  toggleRowCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage, fetchAllReconLines } from "@/lib/cycleCountApi";
import type { CcReconLine, CcRecountRow } from "@/types/cycleCount";
import AssignRecountDialog from "../RecountQueue/AssignRecountDialog";
import { qtyTone, rulesText, signedQty } from "../RecountQueue/RecountUi";
import LineDialog from "./LineDialog";
import PlanCard from "./PlanCard";
import { blockText, type Draft, draftError, Flag, HIDDEN, initialDraft, LineFlags, PercentPill, ReconStatusBadge, reconTone, recountReason, sameDraft, toDecision, valueText } from "./ReconUi";

type Tab = "variance" | "reconciliation" | "recount";
type Confirm = "reconcile" | "reopen" | "submit" | "discard";

const TABS: { key: Tab; label: string; sub: string }[] = [
  { key: "variance", label: "Variance Summary", sub: "Report view • all variances" },
  { key: "reconciliation", label: "Reconciliation", sub: "Supervisor actions • Accept / Adjust / Reject" },
  { key: "recount", label: "Recount Queue", sub: "Read-only • recount per line" },
];
const COLUMNS: Record<Tab, string[]> = {
  variance: ["Plan", "Warehouse", "Scope", "Item", "System", "Counted", "Variance", "Value", "Flags", "Open"],
  reconciliation: ["Plan / Scope", "Item", "System", "Final Count", "Variance", "Value", "Recon Status", "Action", "Remarks"],
  recount: ["Plan / Scope", "Item", "System", "Counted", "Recount", "Assignee", "Due", "Reason", "Open", "Ops"],
};
const RIGHT = new Set(["System", "Counted", "Final Count", "Variance", "Value"]);
const STICKY: Record<Tab, string | null> = { variance: "Open", reconciliation: null, recount: "Ops" };
const STATUS_LABEL: Record<Tab, string> = { variance: "Plan Status", reconciliation: "Recon Status", recount: "Recount Status" };
const STATUS_PARAM: Record<Tab, string> = { variance: "plan_status", reconciliation: "recon_status", recount: "recount_status" };
const PAGE_SIZES = [5, 10, 25, 50];
const SEARCH_DELAY_MS = 400;
const REMARKS_MAX = 500;
const RECON_ICONS: Record<string, LucideIcon> = { Pending: Hourglass, Accepted: BadgeCheck, Adjusted: Scale, Rejected: X };
const RECOUNT_ICONS: Record<string, LucideIcon> = { "Not Required": Minus, Queued: Hourglass, Assigned: ClipboardList, "In-Recount": Timer, Resolved: BadgeCheck, Closed: Lock };
const cellInput = "min-h-9 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-[13px] text-gray-900 focus:border-blue-light-500 focus:outline-none dark:border-gray-800 dark:bg-gray-950 dark:text-white/90";
const errRing = "border-red-400! dark:border-red-500!";

export default function ReconciliationClient() {
  const { toast, showToast, clearToast } = useToast();

  const [tab, setTab] = useState<Tab>("reconciliation");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [pickedPlan, setPickedPlan] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [onlyVariance, setOnlyVariance] = useState(false);
  const [breach, setBreach] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZES[1]);
  const [drafts, setDrafts] = useState<Record<string, { line: CcReconLine; draft: Draft }>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState<CcReconLine | null>(null);
  const [recountFor, setRecountFor] = useState<{ row: CcRecountRow; lineIds: string[] } | null>(null);
  const [requesting, setRequesting] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const base = useCcQuery("recon-base", async (signal) => {
    const me = (await ccApi.me(signal)).data;
    const p = me.permissions;
    if (!p.manage && !p.reconcile && !p.approve) return { me, options: null, actions: [] as string[] };
    const [options, general] = await Promise.all([ccApi.reconOptions(signal), ccApi.options(signal)]);
    return { me, options: options.data, actions: general.data.reconciliationActions };
  });
  const baseData = base.data || base.lastData;
  const me = baseData?.me;
  const options = baseData?.options;
  const actions = baseData?.actions || [];

  const onRecon = tab === "reconciliation";
  const picker = useCcQuery(options && onRecon ? `recon-picker-${warehouseId}` : null, (signal) => ccApi.reconPlans({ warehouse_id: warehouseId }, signal));
  const pickerPlans = picker.data?.data || picker.lastData?.data || [];
  const planId = pickedPlan ?? pickerPlans[0]?.cycle_count_id ?? "";
  const card = useCcQuery(options && onRecon && planId ? `recon-card-${planId}` : null, (signal) => ccApi.reconPlan(planId, signal));
  const lastCard = card.data?.data || card.lastData?.data;
  const plan = planId && lastCard?.cycle_count_id === planId ? lastCard : null;

  const filters = useMemo(
    () => ({
      search,
      warehouse_id: warehouseId,
      plan_id: planId,
      [STATUS_PARAM[tab]]: status,
      only_variance: onlyVariance ? "true" : "",
      breach: breach ? "true" : "",
      recount_only: tab === "recount" ? "true" : "",
    }),
    [search, warehouseId, planId, tab, status, onlyVariance, breach]
  );
  const query = useMemo(() => ({ ...filters, page, limit }), [filters, page, limit]);
  const listKey = options && (!onRecon || planId) ? JSON.stringify(query) : null;
  const list = useCcQuery(listKey, (signal) => ccApi.reconLines(query, signal));

  const shown = listKey ? list.data || list.lastData : null;
  const rows = shown?.data || [];
  const summary = shown?.summary;
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);
  const columns = COLUMNS[tab];
  const dirtyCount = Object.keys(drafts).length;
  const canReconcile = Boolean(me?.permissions.reconcile);
  const canRequest = (l: CcReconLine) => Boolean(me?.permissions.manage) && l.recount_enabled && l.recount_status === "Queued";

  const planChoices = onRecon
    ? [...pickerPlans.map((p) => ({ id: p.cycle_count_id, text: `${p.count_number} • ${p.warehouse_code} • ${p.count_status}` })), ...(plan && !pickerPlans.some((p) => p.cycle_count_id === plan.cycle_count_id) ? [{ id: plan.cycle_count_id, text: `${plan.count_number} • ${plan.warehouse_code} • ${plan.count_status}` }] : [])]
    : (options?.plans || []).filter((p) => !warehouseId || p.warehouse_id === warehouseId).map((p) => ({ id: p.cycle_count_id, text: `${p.count_number} • ${p.plan_type} • ${p.count_status}` }));
  const statusChoices = tab === "variance" ? options?.plan_statuses || [] : tab === "reconciliation" ? options?.recon_statuses || [] : options?.recount_statuses || [];

  const refresh = (withBase = false) => {
    list.reload();
    if (onRecon) {
      card.reload();
      picker.reload();
    }
    if (withBase) base.reload();
  };

  const applyPlan = (value: string) => {
    setPickedPlan(value);
    setPage(1);
  };

  const changePlan = (value: string) => {
    if (value === planId) return;
    if (dirtyCount) {
      setPendingPlan(value);
      setConfirm("discard");
    } else applyPlan(value);
  };

  const switchTab = (key: Tab) => {
    if (pickedPlan === null) setPickedPlan(planId);
    setTab(key);
    setStatus("");
    setPage(1);
  };

  const resetFilters = () => {
    setSearchText("");
    setSearch("");
    setWarehouseId("");
    setStatus("");
    setOnlyVariance(false);
    setBreach(false);
    setPage(1);
    if (!dirtyCount) setPickedPlan("");
  };

  const draftOf = (line: CcReconLine) => drafts[line.cycle_count_dtl_id]?.draft || initialDraft(line);

  const updateDraft = (line: CcReconLine, patch: Partial<Draft>) => {
    setDrafts((prev) => {
      const id = line.cycle_count_dtl_id;
      const next = { ...(prev[id]?.draft || initialDraft(line)), ...patch };
      const copy = { ...prev };
      if (sameDraft(next, initialDraft(line))) delete copy[id];
      else copy[id] = { line, draft: next };
      return copy;
    });
  };

  const saveDrafts = async () => {
    const items = Object.values(drafts);
    const bad = items.filter(({ line, draft }) => draftError(line, draft));
    if (bad.length) {
      setShowErrors(true);
      showToast("error", `${bad.length} line(s) need fixing: ${draftError(bad[0].line, bad[0].draft)}`);
      return;
    }
    setSaving(true);
    try {
      const result = await ccApi.saveReconciliation(planId, items.map(({ line, draft }) => toDecision(line, draft)));
      setDrafts({});
      setShowErrors(false);
      showToast("success", result.message);
      refresh();
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const saveOne = async (line: CcReconLine, draft: Draft) => {
    try {
      const result = await ccApi.saveReconciliation(line.cycle_count_id, [toDecision(line, draft)]);
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[line.cycle_count_dtl_id];
        return copy;
      });
      setActive(null);
      showToast("success", result.message);
      refresh();
      return null;
    } catch (error) {
      return errorMessage(error);
    }
  };

  const requestRecount = async (line: CcReconLine) => {
    setRequesting(line.cycle_count_dtl_id);
    try {
      const queue = await ccApi.recountQueue({ search: line.count_number, status: "Queued", limit: 50 });
      const row = queue.data.find((r) => r.row_type === "plan" && r.cycle_count_id === line.cycle_count_id);
      if (row) {
        setActive(null);
        setRecountFor({ row, lineIds: [line.cycle_count_dtl_id] });
      } else showToast("error", `No queued recount found for ${line.count_number}.`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setRequesting(null);
    }
  };

  const runConfirm = async (remarks: string) => {
    if (confirm === "discard") {
      setDrafts({});
      setShowErrors(false);
      if (pendingPlan !== null) applyPlan(pendingPlan);
      setPendingPlan(null);
      setConfirm(null);
      return;
    }
    if (!plan) return;
    setConfirmBusy(true);
    try {
      const id = plan.cycle_count_id;
      const result = confirm === "reconcile" ? await ccApi.reconcilePlan(id) : confirm === "reopen" ? await ccApi.reopenPlan(id, remarks) : await ccApi.submitApproval(id, remarks);
      showToast("success", result.message);
      refresh(true);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllReconLines(filters);
      downloadCsv(
        `reconciliation-${tab}`,
        ["Plan No", "Plan Type", "Plan Status", "Warehouse", "BIN", "Zone", "Item Code", "Item Name", "Category", "Batch", "UOM", "System Qty", "Counted Qty", "Variance Qty", "Variance %", "Variance Value", "Tolerance %", "Tolerance Breach", "High Value", "Found Stock", "Severity", "Recount Status", "Recount Round", "Recount Task", "Recount Assignee", "Recount Due", "Recon Status", "Action", "Final Qty", "Variance Reason", "Remarks", "Reconciled By", "Reconciled At"],
        all.map((l) => {
          const hide = (value: unknown) => (l.show_system_qty ? value : HIDDEN);
          const yes = (value: boolean | null) => (l.show_system_qty ? (value ? "Yes" : "No") : HIDDEN);
          return [
            l.count_number, l.plan_type, l.plan_status, l.warehouse_code, l.bin_code, l.zone_name || "", l.item_code, l.item_name, l.category || "", l.batch_number || "", l.uom || "",
            hide(l.system_qty), l.counted_qty, hide(l.variance_qty), hide(l.variance_percent), hide(l.variance_value), l.tolerance_percent,
            yes(l.tolerance_breach), yes(l.high_value), yes(l.found_stock), l.severity || "", l.recount_status, l.recount_round, l.recount_task_number || "",
            l.recount_assignee_name || "", l.recount_due_date || "", l.recon_status, l.reconciliation_action || "", hide(l.final_qty ?? ""), l.variance_reason_name || "",
            l.reconciliation_remarks || "", l.reconciled_by_name || "", l.reconciled_at || "",
          ];
        })
      );
      showToast("success", `Exported ${all.length} line(s).`);
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const noAccess = me && !options;
  const statTiles = (keys: string[], counts: Record<string, number> | undefined, icons: Record<string, LucideIcon>, tone: (s: string) => string) => (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-1">
      {keys.map((s) => (
        <StatTile key={s} label={s} value={counts?.[s] ?? "-"} tone={tone(s)} icon={icons[s] || ClipboardList} active={status === s} onClick={() => { setStatus(status === s ? "" : s); setPage(1); }} />
      ))}
    </div>
  );
  const num = (value: number | undefined) => (value === undefined ? "-" : value);

  const renderRow = (l: CcReconLine) => {
    const id = l.cycle_count_dtl_id;
    const sys = l.show_system_qty ? formatQty(l.system_qty) : HIDDEN;
    const planCell = (
      <td className="px-2 py-3">
        <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.count_number}</div>
        <div className="line-clamp-2 max-w-[120px] break-all text-xs text-gray-500 dark:text-gray-400" title={`${l.warehouse_code} • BIN ${l.bin_code}`}>{l.bin_code}</div>
        <div className="mt-1">{l.recount_status === "Not Required" ? <Flag text="No Recount" tone="gray" /> : <span className={cx("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", queueTone(l.recount_status))}>Recount {l.recount_status}</span>}</div>
      </td>
    );
    const itemCell = (
      <td className="px-2 py-3">
        <div className="whitespace-nowrap font-semibold">{l.item_code}</div>
        <div className="max-w-[130px] truncate text-xs text-gray-500 dark:text-gray-400" title={l.item_name}>{l.item_name}</div>
        {l.batch_number && <div className="max-w-[130px] truncate text-xs text-gray-500 dark:text-gray-400">Batch {l.batch_number}</div>}
      </td>
    );
    const varianceCell = (
      <td className="whitespace-nowrap px-2 py-3 text-right">
        <div className={cx("font-semibold tabular-nums", qtyTone(l.variance_qty))}>{signedQty(l.variance_qty, l.show_system_qty ? "-" : HIDDEN)}</div>
        <div className="mt-1">
          <PercentPill line={l} />
        </div>
      </td>
    );
    const valueCell = <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{valueText(l)}</td>;
    const openBtn = (
      <button type="button" className={cx(linkBtn, "text-blue-light-600 dark:text-blue-light-300")} onClick={() => setActive(l)}>
        Open
      </button>
    );

    if (tab === "reconciliation") {
      const draft = draftOf(l);
      const dirty = Boolean(drafts[id]);
      const editable = l.can_decide && canReconcile && !saving;
      const error = showErrors && dirty ? draftError(l, draft) : null;
      const reasonMissing = Boolean(error && !draft.reason && draft.action);
      return (
        <tr key={id} className={cx(trCls, list.loading && "opacity-60")}>
          {planCell}
          {itemCell}
          <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{sys}</td>
          <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">
            {editable && draft.action === "Adjust" ? (
              <input id={`rv-final-${id}`} type="number" min={0} step="any" inputMode="decimal" aria-label={`Final count ${l.item_code}`} className={cx(cellInput, "w-20 text-right", error && draft.finalQty.trim() === "" && errRing)} value={draft.finalQty} onChange={(e) => updateDraft(l, { finalQty: e.target.value })} />
            ) : (
              <>
                <div className="font-semibold">{formatQty(l.final_qty ?? l.counted_qty)}</div>
                {l.final_qty !== null && l.final_qty !== l.counted_qty && <div className="text-xs text-gray-500 dark:text-gray-400">Counted {formatQty(l.counted_qty)}</div>}
              </>
            )}
          </td>
          {varianceCell}
          {valueCell}
          <td className="px-2 py-3">
            <ReconStatusBadge status={l.recon_status} />
            {dirty && <div className="mt-1"><Flag text="Edited" tone="blue" /></div>}
          </td>
          <td className="px-2 py-3">
            {editable ? (
              <div className="w-36 space-y-1.5">
                <select id={`rv-action-${id}`} aria-label={`Action ${l.item_code}`} className={cx(cellInput, error && !draft.action && errRing)} value={draft.action} onChange={(e) => updateDraft(l, { action: e.target.value })}>
                  <option value="">Select</option>
                  {actions.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
                <select id={`rv-reason-${id}`} aria-label={`Variance reason ${l.item_code}`} className={cx(cellInput, reasonMissing && errRing)} value={draft.reason} onChange={(e) => updateDraft(l, { reason: e.target.value })}>
                  <option value="">{l.reason_required ? "Reason (required)" : "Reason"}</option>
                  {options?.reason_codes.map((r) => (
                    <option key={r.reason_code} value={r.reason_code}>{r.reason_name}</option>
                  ))}
                </select>
                {error && <p className={cx(errorTextCls, "leading-4")}>{error}</p>}
              </div>
            ) : (
              <div className="w-36 space-y-1">
                {l.reconciliation_action && <div className="text-[13px] font-semibold">{l.reconciliation_action}{l.variance_reason_name ? ` • ${l.variance_reason_name}` : ""}</div>}
                {l.decision_block && <Flag text={blockText(l)} tone={l.decision_block === "recount_due" ? "red" : "amber"} />}
                {l.decision_block === "recount_due" && canRequest(l) && (
                  <button type="button" className={cx(linkBtn, "block text-brand-600 dark:text-brand-300")} onClick={() => void requestRecount(l)} disabled={requesting !== null}>
                    {requesting === id ? "Opening..." : "Request Recount"}
                  </button>
                )}
              </div>
            )}
            <button type="button" className={cx(linkBtn, "text-xs text-blue-light-600 dark:text-blue-light-300")} onClick={() => setActive(l)}>
              View details
            </button>
          </td>
          <td className="px-2 py-3">
            {editable ? (
              <input id={`rv-remarks-${id}`} aria-label={`Remarks ${l.item_code}`} className={cx(cellInput, "min-w-[7rem]")} value={draft.remarks} maxLength={REMARKS_MAX} placeholder="Reason for audit trail..." onChange={(e) => updateDraft(l, { remarks: e.target.value })} />
            ) : (
              <div className="max-w-[140px] truncate text-xs text-gray-600 dark:text-gray-300" title={l.reconciliation_remarks || ""}>{l.reconciliation_remarks || "-"}</div>
            )}
          </td>
        </tr>
      );
    }

    if (tab === "recount") {
      return (
        <tr key={id} className={cx(trCls, list.loading && "opacity-60")}>
          {planCell}
          {itemCell}
          <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{sys}</td>
          <td className="whitespace-nowrap px-2 py-3 text-right tabular-nums">
            <div className="font-semibold">{formatQty(l.counted_qty)}</div>
            {l.recount_round > 0 && <div className="text-xs text-gray-500 dark:text-gray-400">{formatQty(l.previous_qty)} → {formatQty(l.recount_qty)}</div>}
          </td>
          <td className="px-2 py-3">
            <QueueStatusBadge status={l.recount_status} />
            <div className="mt-1 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">Round {l.recount_round} of {l.max_recount_rounds}</div>
          </td>
          <td className="px-2 py-3">
            <div className="max-w-[110px] truncate font-semibold" title={l.recount_assignee_name || ""}>{l.recount_assignee_name || "—"}</div>
            {l.recount_task_number && <div className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">{l.recount_task_number}</div>}
          </td>
          <td className="whitespace-nowrap px-2 py-3">{formatDate(l.recount_due_date)}</td>
          <td className="px-2 py-3 text-[13px]">{recountReason(l)}</td>
          <td className="px-2 py-3">{openBtn}</td>
          <td className={cx(stickyEndCls, "px-2 py-3")}>
            {canRequest(l) ? (
              <button type="button" className={cx(linkBtn, "max-w-[4.5rem] leading-4 text-brand-600 dark:text-brand-300")} onClick={() => void requestRecount(l)} disabled={requesting !== null}>
                {requesting === id ? "Opening..." : "Request Recount"}
              </button>
            ) : (
              <span className="text-xs text-gray-500 dark:text-gray-400">—</span>
            )}
          </td>
        </tr>
      );
    }

    return (
      <tr key={id} className={cx(trCls, list.loading && "opacity-60")}>
        <td className="px-2 py-3">
          <div className="whitespace-nowrap font-semibold text-gray-800 dark:text-white/90">{l.count_number}</div>
          <div className="mt-1"><PlanStatusBadge status={l.plan_status} /></div>
        </td>
        <td className="px-2 py-3">
          <div className="max-w-[90px] truncate font-semibold" title={l.warehouse_code}>{l.warehouse_code}</div>
          <div className="max-w-[90px] truncate text-xs text-gray-500 dark:text-gray-400" title={l.warehouse_name}>{l.warehouse_name}</div>
        </td>
        <td className="px-2 py-3">
          <div className="line-clamp-2 max-w-[120px] break-all text-xs font-semibold" title={l.bin_code}>{l.bin_code}</div>
          <div className="max-w-[110px] truncate text-xs text-gray-500 dark:text-gray-400">{l.zone_name || "-"}</div>
        </td>
        {itemCell}
        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{sys}</td>
        <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums">{formatQty(l.counted_qty)}</td>
        {varianceCell}
        {valueCell}
        <td className="px-2 py-3"><LineFlags line={l} /></td>
        <td className={cx(stickyEndCls, "px-2 py-3")}>{openBtn}</td>
      </tr>
    );
  };

  const toleranceText = onRecon && plan ? `${plan.count_number}: ${rulesText(plan)}.` : "Each plan's own tolerance % and high-value limit apply (shown in the line popup).";

  return (
    <div className={pageCls}>
      <PageBreadcrumb pageTitle="Cycle Count • Reconciliation & Variance" />

      <div className={cx(pageCardCls, "min-h-screen")}>
        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className={pageTitleCls}>Reconciliation & Variance</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-300">Variance review → Recount Queue (if needed) → Supervisor reconciliation → Approval → Posting.</p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-2 max-sm:[&>*]:flex-1">
              <button type="button" className={btnRed} onClick={() => void exportCsv()} disabled={exporting || !rows.length}>
                <Download size={16} /> {exporting ? "Exporting..." : "Export CSV"}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button type="button" className={btnGhost} onClick={() => refresh()} disabled={!options} aria-label="Refresh" title="Refresh">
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
            <NoAccess message={`Reconciliation & Variance needs the manage, reconcile or approve permission (you are signed in as ${me.role}).`} />
          </div>
        )}

        <div className="mb-4 rounded-2xl border border-gray-200/80 bg-gray-50/80 p-1.5 dark:border-gray-800 dark:bg-white/[0.02]">
          <div role="tablist" aria-label="Reconciliation views" className="custom-scrollbar flex gap-1 overflow-x-auto overscroll-x-contain">
            {TABS.map((t) => {
              const on = t.key === tab;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => switchTab(t.key)} className={cx(on ? segOnCls : segIdleCls, "flex-col! items-start! px-4! py-2!")}>
                  <span>{t.label}</span>
                  <span className={cx("text-[11px] font-medium", on ? "text-white/80" : "text-gray-400 dark:text-gray-500")}>{t.sub}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={cx(filterBarCls, "mb-4")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelCls} htmlFor="rv-search">Search</label>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input id="rv-search" className={cx(inputCls, "pl-9")} placeholder="Plan / Item / BIN / Category / Batch" value={searchText} maxLength={100} onChange={(e) => setSearchText(e.target.value)} disabled={!options} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="rv-warehouse">Warehouse</label>
              <select id="rv-warehouse" className={inputCls} value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setPage(1); }} disabled={!options}>
                <option value="">All</option>
                {options?.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>{w.warehouse_code} • {w.warehouse_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="rv-plan">Plan</label>
              <select id="rv-plan" className={inputCls} value={planId} onChange={(e) => changePlan(e.target.value)} disabled={!options || saving}>
                <option value="">{onRecon ? "Select a plan" : "All"}</option>
                {planChoices.map((p) => (
                  <option key={p.id} value={p.id}>{p.text}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="rv-status">{STATUS_LABEL[tab]}</label>
              <select id="rv-status" className={inputCls} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} disabled={!options}>
                <option value="">All</option>
                {statusChoices.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center">
            <div className="text-xs text-gray-600 dark:text-gray-300">
              <span className="font-semibold text-gray-800 dark:text-white/90">Variance Threshold:</span> {toleranceText} Over the tolerance → recount required.
            </div>
            <label className={toggleRowCls} htmlFor="rv-only-variance">
              <span className="font-medium text-gray-700 dark:text-gray-200">Only Variance</span>
              <input id="rv-only-variance" type="checkbox" className={switchCls} checked={onlyVariance} onChange={(e) => { setOnlyVariance(e.target.checked); setPage(1); }} disabled={!options} />
            </label>
            <label className={toggleRowCls} htmlFor="rv-breach">
              <span className="font-medium text-gray-700 dark:text-gray-200">Tolerance Breach</span>
              <input id="rv-breach" type="checkbox" className={switchCls} checked={breach} onChange={(e) => { setBreach(e.target.checked); setPage(1); }} disabled={!options} />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
          <div className="min-w-0 2xl:col-span-9">
            {list.error && (
              <div className="mb-4">
                <ErrorBanner message={list.error} onRetry={list.reload} />
              </div>
            )}

            {onRecon && plan?.can_decide && canReconcile && (
              <div className="mb-3 flex flex-col gap-2 rounded-xl border border-blue-light-200/70 bg-blue-light-25/70 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-blue-light-500/20 dark:bg-blue-light-500/5">
                <span className="text-gray-700 dark:text-gray-200">{dirtyCount ? `${dirtyCount} unsaved decision(s) on ${plan?.count_number || "this plan"}.` : "Pick Accept / Adjust / Reject per line, then save."}</span>
                <div className="flex gap-2 max-sm:[&>*]:flex-1">
                  <button type="button" className={btnOutline} onClick={() => { setPendingPlan(null); setConfirm("discard"); }} disabled={!dirtyCount || saving}>
                    Discard
                  </button>
                  <button type="button" className={btnBlue} onClick={() => void saveDrafts()} disabled={!dirtyCount || saving}>
                    <Save size={16} /> {saving ? "Saving..." : `Save decisions (${dirtyCount})`}
                  </button>
                </div>
              </div>
            )}

            <div className={tableWrapCls}>
              <table className="w-full border-collapse text-[13px]">
                <thead className="bg-gray-100 dark:bg-gray-800">
                  <tr>
                    {columns.map((head) => (
                      <th key={head} className={cx(thCls, "px-2!", "text-brand-500 dark:text-brand-300", RIGHT.has(head) && "text-right", head === STICKY[tab] && stickyEndHeadCls)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-gray-700 dark:text-gray-200">
                  {listKey && list.loading && !rows.length && <SkeletonRows rows={5} cols={columns.length} />}
                  {!baseData && !base.error && <SkeletonRows rows={5} cols={columns.length} />}

                  {rows.map(renderRow)}

                  {onRecon && options && !planId && (
                    <tr>
                      <td colSpan={columns.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                        Select a plan to reconcile (plans In Progress or Reconciled).
                      </td>
                    </tr>
                  )}
                  {listKey && !list.loading && !list.error && rows.length === 0 && (
                    <tr>
                      <td colSpan={columns.length} className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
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
                <label htmlFor="rv-limit">Records per page:</label>
                <select id="rv-limit" value={limit} onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }} className={pagerSelectCls}>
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
              <span className="font-semibold">Flow:</span> Count Execution → Variance → Tolerance check → Recount Queue → Reconciliation → Approval → Stock Adjustment Posting.
            </div>
          </div>

          <div className="min-w-0 space-y-4 2xl:col-span-3">
            <div className={asideCardCls}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-800 dark:text-white">Quick Stats • {TABS.find((t) => t.key === tab)?.label.replace(" Summary", "")}</h3>
                <span className="h-2 w-2 rounded-full bg-brand-500" />
              </div>
              <div className="mt-4 space-y-3 text-sm dark:text-gray-200">
                <StatTile label="Total Lines" value={num(summary?.total)} tone={STAT_BLUE} icon={ListChecks} active={!status} onClick={() => { setStatus(""); setPage(1); }} />
                {tab === "variance" && (
                  <>
                    <StatLine label="Variance Lines" value={num(summary?.variance_lines)} tone={STAT_BLUE} />
                    <StatLine label="Tolerance Breach" value={num(summary?.breach_lines)} tone={STAT_AMBER} />
                    <StatLine label="High Value" value={num(summary?.high_value_lines)} tone={STAT_AMBER} />
                    <StatLine label="Found Stock" value={num(summary?.found_stock_lines)} tone={STAT_AMBER} />
                    <StatLine label="Net Variance Qty" value={summary ? signedQty(summary.net_variance_qty, "-") : "-"} tone={STAT_BLUE} />
                    <StatLine label="Net Variance Value" value={summary ? formatMoney(summary.net_variance_value) : "-"} tone={STAT_BLUE} />
                    {Boolean(summary?.hidden_lines) && <StatLine label="Hidden (blind)" value={num(summary?.hidden_lines)} tone={STAT_AMBER} />}
                  </>
                )}
                {tab === "reconciliation" && (
                  <>
                    {statTiles(options?.recon_statuses || [], summary?.byReconStatus, RECON_ICONS, reconTone)}
                    <StatLine label="Undecided" value={num(summary?.undecided_lines)} tone={STAT_AMBER} />
                    <StatLine label="Recount Due" value={num(summary?.recount_due_lines)} tone={STAT_AMBER} />
                  </>
                )}
                {tab === "recount" && (
                  <>
                    {statTiles(options?.recount_statuses || [], summary?.byRecountStatus, RECOUNT_ICONS, queueTone)}
                    <StatLine label="Tolerance Breach" value={num(summary?.breach_lines)} tone={STAT_AMBER} />
                    <StatLine label="High Value" value={num(summary?.high_value_lines)} tone={STAT_AMBER} />
                  </>
                )}
              </div>
              <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                <span className="font-semibold">Note:</span>{" "}
                {tab === "variance" ? "Variance report across the filtered scope." : tab === "reconciliation" ? "Lines due for a recount stay read-only until the recount is done." : "Request Recount opens the Recount Queue assign popup."}
              </div>
            </div>

            <PlanCard
              tab={tab}
              plan={onRecon ? plan : null}
              loading={onRecon && Boolean(planId) && card.loading && !plan}
              error={onRecon ? card.error : null}
              onRetry={card.reload}
              plans={onRecon ? pickerPlans.map((p) => ({ id: p.cycle_count_id, no: p.count_number, sub: `${p.warehouse_code} • ${p.plan_type}`, status: p.count_status })) : (options?.plans || []).map((p) => ({ id: p.cycle_count_id, no: p.count_number, sub: p.plan_type, status: p.count_status }))}
              pickedId={planId}
              onPick={changePlan}
              dirty={dirtyCount > 0}
              onAction={setConfirm}
            />
          </div>
        </div>
      </div>

      {active && (
        <LineDialog
          line={active}
          start={draftOf(active)}
          actions={actions}
          reasons={options?.reason_codes || []}
          canRequest={canRequest(active)}
          requesting={requesting === active.cycle_count_dtl_id}
          onRequest={() => void requestRecount(active)}
          onSave={(draft) => saveOne(active, draft)}
          onClose={() => setActive(null)}
        />
      )}

      {recountFor && (
        <AssignRecountDialog
          row={recountFor.row}
          lineIds={recountFor.lineIds}
          onClose={(message) => {
            setRecountFor(null);
            if (message) {
              showToast("success", message);
              refresh();
            }
          }}
        />
      )}

      <ConfirmDialog
        key={confirm || "none"}
        open={confirm !== null}
        busy={confirmBusy}
        title={
          confirm === "discard"
            ? "Discard unsaved decisions?"
            : confirm === "reconcile"
              ? `Reconcile ${plan?.count_number}?`
              : confirm === "reopen"
                ? `Reopen ${plan?.count_number}?`
                : `Submit ${plan?.count_number} for approval?`
        }
        message={
          confirm === "discard"
            ? `${dirtyCount} unsaved decision(s) will be lost.`
            : confirm === "reconcile"
              ? "Every counted line must be decided; zero-variance lines are accepted automatically. Decisions lock until the plan is reopened."
              : confirm === "reopen"
                ? "The plan goes back to In Progress so decisions can change."
                : "The plan goes to the approver. Decisions stay locked."
        }
        confirmLabel={confirm === "discard" ? "Discard" : confirm === "reconcile" ? "Reconcile" : confirm === "reopen" ? "Reopen" : "Submit"}
        tone={confirm === "discard" || confirm === "reopen" ? "red" : confirm === "reconcile" ? "green" : "blue"}
        remarks={confirm === "reopen" || confirm === "submit" ? { label: "Remarks", required: false, placeholder: "Optional note for the plan history", maxLength: 1000 } : undefined}
        onConfirm={(remarks) => void runConfirm(remarks)}
        onClose={() => {
          setConfirm(null);
          setPendingPlan(null);
        }}
      />

      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
