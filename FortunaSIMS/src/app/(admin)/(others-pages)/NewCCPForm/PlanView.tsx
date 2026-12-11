"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookCheck,
  CalendarDays,
  Check,
  ClipboardCheck,
  ClipboardList,
  EyeOff,
  FileText,
  Gauge,
  History,
  Hourglass,
  Layers,
  ListChecks,
  Lock,
  PackagePlus,
  Pencil,
  Scale,
  Send,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  UserX,
  Users,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner, NoticeBanner } from "@/components/cycle-count/PageState";
import { ApprovalBadge, PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  actionsCls,
  barCls,
  brandBarCls,
  btnBlue,
  btnOutline,
  btnRed,
  cardCls,
  countTypeLabel,
  cx,
  formatDate,
  formatDateTime,
  formatMoney,
  helperCls,
  pagerBtnCls,
  pagerCls,
  scopeTypeLabel,
  tableWrapCls,
  thSmCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPlanDetail } from "@/types/cycleCount";
import { Heading, HeroBackdrop, IconChip, kvRowCls, SCOPE_ICONS, zebraCls } from "./PlanUi";
import { describeScope } from "./ScopeBuilder";

const HISTORY_PAGE_SIZE = 20;

const NOTICES: Record<string, (plan: CcPlanDetail) => string> = {
  created: (plan) => `Draft plan ${plan.count_number} saved. Release it when the scope is final.`,
  updated: (plan) => `Plan ${plan.count_number} updated.`,
  released: (plan) => `Plan ${plan.count_number} released with ${plan.stats.total_lines} count line(s). Next: assign counters.`,
};

const humanAction = (action: string) => action.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const metaChipCls =
  "inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-gray-200/80 bg-white/80 px-2.5 py-1 text-xs font-medium text-gray-700 shadow-[0_1px_1px_rgba(16,24,40,0.04)] backdrop-blur-sm dark:border-white/10 dark:bg-white/5 dark:text-gray-200";

const TILE_ACCENT = {
  red: "before:bg-red-500",
  green: "before:bg-emerald-500",
  amber: "before:bg-amber-500",
  blue: "before:bg-blue-light-500",
};

function Kv({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={kvRowCls}>
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-gray-800 dark:text-white/90">{children}</dd>
    </div>
  );
}

function Tile({ label, value, tone, icon }: { label: string; value: React.ReactNode; tone?: "red" | "green" | "amber" | "blue"; icon: LucideIcon }) {
  const color =
    tone === "red"
      ? "text-red-600 dark:text-red-400"
      : tone === "green"
        ? "text-emerald-600 dark:text-emerald-400"
        : tone === "amber"
          ? "text-amber-600 dark:text-amber-400"
          : tone === "blue"
            ? "text-blue-light-600 dark:text-blue-light-300"
            : "text-gray-900 dark:text-white";
  return (
    <div
      className={cx(
        "group relative min-w-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white bg-linear-to-b from-white to-gray-50/80 p-3.5 pl-4 shadow-[0_1px_2px_rgba(16,24,40,0.05)] transition duration-200",
        "hover:border-blue-light-200 hover:shadow-[0_14px_28px_-16px_rgba(0,95,153,0.5)] motion-safe:hover:-translate-y-0.5 dark:border-gray-800 dark:from-white/4 dark:to-transparent dark:hover:border-blue-light-500/30",
        "before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-r-full",
        tone ? TILE_ACCENT[tone] : "before:bg-gray-300 dark:before:bg-gray-600"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 pt-1 text-xs font-medium text-gray-500 dark:text-gray-400">{label}</div>
        <IconChip icon={icon} tone={tone || "gray"} size="sm" />
      </div>
      <div className={cx("mt-1 wrap-break-word text-2xl font-bold tracking-[-0.02em] tabular-nums", color)}>{value}</div>
    </div>
  );
}

type Pending = "release" | "close" | "delete" | null;

export default function PlanView({ planId, notice, canOpenTasks }: { planId: string; notice: string | null; canOpenTasks: boolean }) {
  const router = useRouter();
  const { toast, showToast, clearToast } = useToast();
  const [historyPage, setHistoryPage] = useState(1);
  const plan = useCcQuery(`plan|${planId}`, (signal) => ccApi.plan(planId, signal).then((r) => r.data));
  const history = useCcQuery(`history|${planId}|${historyPage}`, (signal) =>
    ccApi.planHistory(planId, { page: historyPage, page_size: HISTORY_PAGE_SIZE }, signal)
  );
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const data = plan.data || plan.lastData;
  const historyShown = history.data || history.lastData;
  const historyRows = historyShown?.data || [];
  const historyPaging = historyShown?.pagination;
  const historyPages = Math.max(historyPaging?.totalPages || 1, 1);

  const run = async (remarks: string) => {
    if (!data || !pending) return;
    setBusy(true);
    setActionError(null);
    try {
      if (pending === "delete") {
        await ccApi.deletePlan(data.cycle_count_id);
        router.push("/CycleCountList");
        return;
      }
      const result = pending === "release" ? await ccApi.releasePlan(data.cycle_count_id) : await ccApi.closePlan(data.cycle_count_id, remarks);
      setPending(null);
      showToast("success", result.message);
      plan.reload();
      setHistoryPage(1);
      history.reload();
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (plan.error && !data) {
    return (
      <div className="space-y-4">
        <ErrorBanner message={plan.error} onRetry={plan.reload} />
        <Link href="/CycleCountList" className={btnOutline}>
          <ArrowLeft size={16} /> Back to list
        </Link>
      </div>
    );
  }
  if (!data) {
    return <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />;
  }

  const { stats, actions } = data;
  const progress = stats.total_lines ? Math.round((stats.counted_lines / stats.total_lines) * 100) : 0;
  const hidden = !data.can_see_system_qty;
  const noticeText = notice && NOTICES[notice] ? NOTICES[notice](data) : null;
  const timeline = [
    ["Created", data.created_at, data.created_by_name],
    ["Released", data.released_at, data.released_by_name],
    ["Reconciled", data.reconciled_at, data.reconciled_by_name],
    ["Approved", data.approved_at, data.approved_by_name],
    ["Posted", data.posted_at, data.posted_by_name],
    ["Closed", data.closed_at, data.closed_by_name],
  ] as const;
  const lastDone = timeline.map(([, at]) => Boolean(at)).lastIndexOf(true);

  return (
    <div className="space-y-6">
      <div className={cx(cardCls, brandBarCls, "@container overflow-hidden p-4 before:z-10 sm:p-6")}>
        <HeroBackdrop />
        <div className="relative flex flex-col gap-4 @4xl:flex-row @4xl:items-center @4xl:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <IconChip icon={ClipboardCheck} tone="solid" size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl dark:text-white">{data.count_number}</h3>
                <PlanStatusBadge status={data.count_status} />
                <ApprovalBadge status={data.approval_status} />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <span className={metaChipCls}>
                  <Layers size={13} className="shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                  {countTypeLabel(data.count_type)}
                </span>
                <span className={metaChipCls}>
                  <Warehouse size={13} className="shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                  <span className="min-w-0 wrap-break-word">
                    {data.warehouse_code} - {data.warehouse_name}
                  </span>
                </span>
                <span className={metaChipCls}>
                  <CalendarDays size={13} className="shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                  {formatDate(data.plan_date)}
                </span>
              </div>
              {data.count_status !== "Draft" && (
                <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-500/20 dark:bg-brand-500/15 dark:text-brand-300">
                  <Lock size={12} /> Scope is locked after release.
                </p>
              )}
            </div>
          </div>
          <div className={cx(actionsCls, "@4xl:justify-end")}>
            <Link href="/CycleCountList" className={btnOutline}>
              <ArrowLeft size={16} /> Back to list
            </Link>
            {actions.edit && (
              <Link href={`/NewCCPForm?mode=edit&id=${data.cycle_count_id}`} className={btnOutline}>
                <Pencil size={16} /> Edit
              </Link>
            )}
            {actions.release && (
              <button type="button" className={btnRed} onClick={() => { setActionError(null); setPending("release"); }}>
                <Send size={16} /> Release
              </button>
            )}
            {actions.assign && (
              <Link href={`/CCPAssignment?id=${data.cycle_count_id}`} className={btnBlue}>
                <Users size={16} /> Assign counters
              </Link>
            )}
            {stats.counters > 0 && canOpenTasks && (
              <Link href={`/countexecution?search=${encodeURIComponent(data.count_number)}`} className={btnOutline}>
                <ClipboardList size={16} /> Count tasks
              </Link>
            )}
            {actions.approve && (
              <Link href={`/CCPApprovals?search=${encodeURIComponent(data.count_number)}`} className={btnBlue}>
                <ClipboardCheck size={16} /> Approval decision
              </Link>
            )}
            {actions.post && (
              <Link href={`/StockAdjustmentPosting?plan=${data.cycle_count_id}`} className={btnBlue}>
                <BookCheck size={16} /> Post adjustments
              </Link>
            )}
            {actions.close && (
              <button type="button" className={btnOutline} onClick={() => { setActionError(null); setPending("close"); }}>
                <X size={16} /> Close plan
              </button>
            )}
            {actions.delete && (
              <button type="button" className={cx(btnOutline, "text-red-600! hover:text-red-700! dark:text-red-400! dark:hover:text-red-300!")} onClick={() => { setActionError(null); setPending("delete"); }}>
                <Trash2 size={16} /> Delete draft
              </button>
            )}
          </div>
        </div>
      </div>

      {noticeText && (
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <NoticeBanner message={noticeText} />
          </div>
          <button type="button" className={cx(btnOutline, "py-2")} onClick={() => router.replace(`/NewCCPForm?mode=view&id=${data.cycle_count_id}`)}>
            Dismiss
          </button>
        </div>
      )}
      {plan.error && <ErrorBanner message={plan.error} onRetry={plan.reload} />}

      <div className="@container">
        <div className="grid grid-cols-1 gap-4 sm:gap-6 @4xl:grid-cols-3">
          <div className={cx(cardCls, "min-w-0 p-4 sm:p-5")}>
            <Heading icon={FileText} title="Plan details" className="mb-3" />
            <dl className="space-y-0.5">
              <Kv label="Plan type">{countTypeLabel(data.count_type)}</Kv>
              <Kv label="Warehouse">{data.warehouse_code} - {data.warehouse_name}</Kv>
              <Kv label="Plan date">{formatDate(data.plan_date)}</Kv>
              <Kv label="Frequency">{data.frequency || (data.count_type === "Cycle" ? "One-time" : "Not used")}</Kv>
              <Kv label="Count mode">{data.count_mode}</Kv>
              <Kv label="Remarks">{data.remarks || "-"}</Kv>
              {data.approval_remarks && <Kv label="Approval remarks">{data.approval_remarks}</Kv>}
            </dl>
          </div>

          <div className={cx(cardCls, "min-w-0 p-4 sm:p-5")}>
            <Heading icon={SlidersHorizontal} title="Rules" className="mb-3" />
            <dl className="space-y-0.5">
              <Kv label="Freeze movements">
                {!data.freeze_movements ? "No" : data.locked_bins > 0 ? `Yes, ${data.locked_bins} bins locked until posted or closed` : "Yes (not locking now)"}
              </Kv>
              <Kv label="Variance tolerance">{data.tolerance_percent} %</Kv>
              <Kv label="High value threshold">{formatMoney(data.high_value_threshold)}</Kv>
              <Kv label="Recount">{data.recount_enabled ? `Yes, up to ${data.max_recount_rounds} round(s)` : "No"}</Kv>
              <Kv label="Blocked stock">{data.include_blocked_stock ? "Included" : "Excluded"}</Kv>
              <Kv label="Expired stock">{data.include_expired_stock ? "Included" : "Excluded"}</Kv>
              <Kv label="Stock adjustment">{data.adjustment_allowed ? "Allowed after approval" : "Not allowed"}</Kv>
            </dl>
          </div>

          <div className={cx(cardCls, "min-w-0 p-4 sm:p-5")}>
            <Heading icon={History} title="Timeline" className="mb-4" />
            <ol>
              {timeline.map(([label, at, by], index) => {
                const current = index === lastDone;
                return (
                  <li key={label} className="relative flex items-start gap-3 pb-4 text-sm last:pb-0">
                    {index < timeline.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={cx(
                          "absolute -bottom-0.5 left-2.75 top-7 w-0.5 rounded-full",
                          timeline[index + 1]?.[1] ? "bg-linear-to-b from-blue-light-500 to-blue-light-400" : "bg-gray-200 dark:bg-white/10"
                        )}
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={cx(
                        "relative mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                        !at
                          ? "border-2 border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-900"
                          : current
                            ? "bg-linear-to-b from-brand-500 to-brand-600 text-white ring-4 ring-brand-500/15 shadow-[0_4px_12px_-4px_rgba(200,16,46,0.75)] dark:ring-brand-500/25"
                            : "bg-linear-to-b from-blue-light-500 to-blue-light-600 text-white shadow-[0_4px_10px_-4px_rgba(0,95,153,0.7)]"
                      )}
                    >
                      {at && <Check size={13} strokeWidth={3} />}
                    </span>
                    <div className={cx("min-w-0 flex-1 rounded-lg", current && "-my-1 bg-brand-25 px-2.5 py-1 ring-1 ring-inset ring-brand-500/15 dark:bg-brand-500/10")}>
                      <div
                        className={cx(
                          at ? "font-semibold" : "font-normal",
                          !at ? "text-gray-500 dark:text-gray-400" : current ? "text-brand-700 dark:text-brand-200" : "text-gray-800 dark:text-white/90"
                        )}
                      >
                        {label}
                      </div>
                      {at && (
                        <div className={helperCls}>
                          {formatDateTime(at)}
                          {by ? ` · ${by}` : ""}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>

      <div className={cx(cardCls, "@container p-4 sm:p-5")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Heading icon={Gauge} title="Progress" />
          {hidden && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
              <EyeOff size={13} className="shrink-0" aria-hidden="true" />
              Blind count: variance hidden while counting
            </span>
          )}
        </div>
        {data.count_status === "Draft" ? (
          <p className="flex items-center gap-2.5 rounded-xl border border-dashed border-gray-200 px-4 py-3 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
            <Hourglass size={16} className="shrink-0" aria-hidden="true" />
            Count lines are created when the plan is released.
          </p>
        ) : (
          <>
            <div className="mb-5 rounded-2xl border border-gray-200/80 bg-white/60 p-4 dark:border-gray-800 dark:bg-white/2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
                <span>
                  {stats.counted_lines} of {stats.total_lines} lines counted
                </span>
                <span className="rounded-full bg-blue-light-50 px-2.5 py-0.5 text-sm font-bold tabular-nums text-blue-light-700 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/15 dark:text-blue-light-200">{progress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Lines counted"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="h-3 w-full overflow-hidden rounded-full bg-gray-200/80 shadow-[inset_0_1px_2px_rgba(16,24,40,0.12)] dark:bg-white/10"
              >
                <div
                  className={cx(barCls, "relative h-full motion-safe:transition-[width] motion-safe:duration-700 after:absolute after:inset-x-1 after:top-0.5 after:h-1 after:rounded-full after:bg-white/35")}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4 @6xl:grid-cols-8">
              <Tile label="Count lines" value={stats.total_lines} icon={ListChecks} />
              <Tile label="Pending" value={stats.pending_lines} tone="amber" icon={Hourglass} />
              <Tile label="Not assigned" value={stats.unassigned_lines} tone={stats.unassigned_lines ? "red" : undefined} icon={UserX} />
              <Tile label="Counters" value={stats.counters} tone="blue" icon={Users} />
              <Tile label="Open tasks" value={stats.open_tasks} icon={ClipboardList} />
              <Tile label="Found items" value={stats.found_lines} icon={PackagePlus} />
              <Tile label="Variance lines" value={hidden ? "Hidden" : stats.variance_lines ?? "-"} tone={stats.variance_lines ? "red" : undefined} icon={TriangleAlert} />
              <Tile label="Net variance" value={hidden ? "Hidden" : formatMoney(stats.net_value)} tone={(stats.net_value || 0) < 0 ? "red" : "green"} icon={Scale} />
            </div>
          </>
        )}
      </div>

      <div className={cx(cardCls, "p-4 sm:p-5")}>
        <Heading icon={Layers} title="Scope" className="mb-4" />
        <div className={cx(tableWrapCls, "max-h-96 overflow-y-auto")}>
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-1 bg-gray-50 dark:bg-white/5">
              <tr>
                <th className={cx(thSmCls, "px-4 text-gray-600 dark:text-gray-300")}>Type</th>
                <th className={cx(thSmCls, "px-4 text-gray-600 dark:text-gray-300")}>What is counted</th>
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {data.scope.map((row) => (
                <tr key={row.scope_id} className={cx(trCls, zebraCls)}>
                  <td className="whitespace-nowrap px-4 py-2 font-semibold">
                    <span className="inline-flex items-center gap-2">
                      <IconChip icon={SCOPE_ICONS[row.scope_type] || Layers} size="sm" />
                      {scopeTypeLabel(row.scope_type)}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    {row.scope_type === "WAREHOUSE"
                      ? `All stock in ${data.warehouse_code}`
                      : describeScope(row)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className={cx(cardCls, "p-4 sm:p-5")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Heading icon={History} title="History" />
          {historyPaging && historyPaging.total > 0 && <span className={helperCls}>{historyPaging.total} entries</span>}
        </div>
        {history.error && <ErrorBanner message={history.error} onRetry={history.reload} />}
        <div className={cx(tableWrapCls, "max-h-120 overflow-y-auto")}>
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-1 bg-gray-50 dark:bg-white/5">
              <tr>
                {["When", "Action", "Status", "By", "Remarks"].map((head) => (
                  <th key={head} className={cx(thSmCls, "px-4 text-gray-600 dark:text-gray-300")}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {historyRows.map((row) => (
                <tr key={row.history_id} className={cx(trCls, zebraCls, history.loading && "opacity-60")}>
                  <td className="whitespace-nowrap px-4 py-2">{formatDateTime(row.action_at)}</td>
                  <td className="px-4 py-2 font-semibold">{humanAction(row.action)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-xs">
                    {row.previous_status && row.previous_status !== row.new_status ? `${row.previous_status} → ${row.new_status}` : row.new_status || "-"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{row.action_by_name || "-"}</td>
                  <td className="px-4 py-2 text-gray-500 dark:text-gray-400">{row.remarks || "-"}</td>
                </tr>
              ))}
              {history.loading && !history.lastData && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                    Loading history...
                  </td>
                </tr>
              )}
              {!history.loading && !history.error && historyRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-gray-500 dark:text-gray-400">
                    No history yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {historyPages > 1 && (
          <div className={cx(pagerCls, "mt-4!")}>
            <div className="text-gray-500 dark:text-gray-300">
              {historyPaging && `Showing ${(historyPaging.page - 1) * historyPaging.limit + 1} to ${Math.min(historyPaging.page * historyPaging.limit, historyPaging.total)} of ${historyPaging.total} entries`}
            </div>
            <div className="flex items-center gap-2 dark:text-gray-200">
              <button type="button" disabled={historyPage <= 1 || history.loading} onClick={() => setHistoryPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
                Previous
              </button>
              <span>
                Page {Math.min(historyPage, historyPages)} of {historyPages}
              </span>
              <button type="button" disabled={historyPage >= historyPages || history.loading} onClick={() => setHistoryPage((p) => p + 1)} className={pagerBtnCls}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={pending === "release"}
        title={`Release ${data.count_number}?`}
        message="Releasing locks the scope and creates the count lines from current stock. The plan can no longer be edited."
        confirmLabel="Release plan"
        tone="red"
        busy={busy}
        error={actionError}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
      <ConfirmDialog
        open={pending === "close"}
        title={`Close ${data.count_number}?`}
        message={
          data.count_status === "Posted"
            ? "The plan is posted. Closing makes it read-only."
            : "This plan is not posted. Closing stops all open counting tasks and no stock is adjusted."
        }
        confirmLabel="Close plan"
        tone="red"
        busy={busy}
        error={actionError}
        remarks={{
          label: "Reason for closing",
          required: data.count_status !== "Posted",
          placeholder: data.count_status === "Posted" ? "Optional note" : "Why is this plan closed without posting?",
        }}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
      <ConfirmDialog
        open={pending === "delete"}
        title={`Delete draft ${data.count_number}?`}
        message="The draft and its scope are removed. Its history entry is kept."
        confirmLabel="Delete draft"
        tone="red"
        busy={busy}
        error={actionError}
        onClose={() => setPending(null)}
        onConfirm={run}
      />
      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
