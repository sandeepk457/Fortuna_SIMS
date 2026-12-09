"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Lock, Pencil, Send, Users, X } from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner, NoticeBanner } from "@/components/cycle-count/PageState";
import { ApprovalBadge, PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import { Toast, useToast } from "@/components/cycle-count/Toast";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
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
  scopeTypeLabel,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPlanDetail } from "@/types/cycleCount";
import { describeScope } from "./ScopeBuilder";

const HISTORY_LIMIT = 50;

const NOTICES: Record<string, (plan: CcPlanDetail) => string> = {
  created: (plan) => `Draft plan ${plan.count_number} saved. Release it when the scope is final.`,
  updated: (plan) => `Plan ${plan.count_number} updated.`,
  released: (plan) => `Plan ${plan.count_number} released with ${plan.stats.total_lines} count line(s). Next: assign counters.`,
};

const humanAction = (action: string) => action.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function Kv({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-gray-100 py-2 text-sm last:border-b-0 dark:border-gray-800">
      <dt className="text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="text-right font-medium text-gray-800 dark:text-white/90">{children}</dd>
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "red" | "green" | "amber" | "blue" }) {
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
    <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
      <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
      <div className={cx("mt-1 text-xl font-semibold", color)}>{value}</div>
    </div>
  );
}

type Pending = "release" | "close" | null;

export default function PlanView({ planId, notice }: { planId: string; notice: string | null }) {
  const router = useRouter();
  const { toast, showToast, clearToast } = useToast();
  const plan = useCcQuery(`plan|${planId}`, (signal) => ccApi.plan(planId, signal).then((r) => r.data));
  const history = useCcQuery(`history|${planId}`, (signal) => ccApi.planHistory(planId, { limit: HISTORY_LIMIT }, signal));
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const data = plan.data || plan.lastData;

  const run = async (remarks: string) => {
    if (!data || !pending) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = pending === "release" ? await ccApi.releasePlan(data.cycle_count_id) : await ccApi.closePlan(data.cycle_count_id, remarks);
      setPending(null);
      showToast("success", result.message);
      plan.reload();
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

  return (
    <div className="space-y-6">
      <div className={cx(cardCls, "flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between")}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xl font-semibold text-gray-900 dark:text-white">{data.count_number}</h3>
            <PlanStatusBadge status={data.count_status} />
            <ApprovalBadge status={data.approval_status} />
          </div>
          <p className={cx(helperCls, "mt-1")}>
            {countTypeLabel(data.count_type)} · {data.warehouse_code} - {data.warehouse_name} · {formatDate(data.plan_date)}
          </p>
          {data.count_status !== "Draft" && (
            <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-500">
              <Lock size={12} /> Scope is locked after release.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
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
          {actions.close && (
            <button type="button" className={btnOutline} onClick={() => { setActionError(null); setPending("close"); }}>
              <X size={16} /> Close plan
            </button>
          )}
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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className={cx(cardCls, "p-5")}>
          <h4 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">Plan details</h4>
          <dl>
            <Kv label="Plan type">{countTypeLabel(data.count_type)}</Kv>
            <Kv label="Warehouse">{data.warehouse_code} - {data.warehouse_name}</Kv>
            <Kv label="Plan date">{formatDate(data.plan_date)}</Kv>
            <Kv label="Frequency">{data.frequency || (data.count_type === "Cycle" ? "One-time" : "Not used")}</Kv>
            <Kv label="Count mode">{data.count_mode}</Kv>
            <Kv label="Remarks">{data.remarks || "-"}</Kv>
            {data.approval_remarks && <Kv label="Approval remarks">{data.approval_remarks}</Kv>}
          </dl>
        </div>

        <div className={cx(cardCls, "p-5")}>
          <h4 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">Rules</h4>
          <dl>
            <Kv label="Variance tolerance">{data.tolerance_percent} %</Kv>
            <Kv label="High value threshold">{formatMoney(data.high_value_threshold)}</Kv>
            <Kv label="Recount">{data.recount_enabled ? `Yes, up to ${data.max_recount_rounds} round(s)` : "No"}</Kv>
            <Kv label="Blocked stock">{data.include_blocked_stock ? "Included" : "Excluded"}</Kv>
            <Kv label="Expired stock">{data.include_expired_stock ? "Included" : "Excluded"}</Kv>
            <Kv label="Stock adjustment">{data.adjustment_allowed ? "Allowed after approval" : "Not allowed"}</Kv>
          </dl>
        </div>

        <div className={cx(cardCls, "p-5")}>
          <h4 className="mb-2 text-base font-semibold text-gray-900 dark:text-white">Timeline</h4>
          <ol className="space-y-2">
            {timeline.map(([label, at, by]) => (
              <li key={label} className="flex items-start gap-3 text-sm">
                <span className={cx("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", at ? "bg-blue-light-500" : "bg-gray-300 dark:bg-gray-700")} />
                <div className="flex-1">
                  <div className={cx("font-medium", at ? "text-gray-800 dark:text-white/90" : "text-gray-400 dark:text-gray-500")}>{label}</div>
                  {at && (
                    <div className={helperCls}>
                      {formatDateTime(at)}
                      {by ? ` · ${by}` : ""}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className={cx(cardCls, "p-5")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-base font-semibold text-gray-900 dark:text-white">Progress</h4>
          {hidden && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">Blind count: variance hidden while counting</span>}
        </div>
        {data.count_status === "Draft" ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Count lines are created when the plan is released.</p>
        ) : (
          <>
            <div className="mb-4">
              <div className="mb-1 flex justify-between text-xs font-semibold text-gray-600 dark:text-gray-300">
                <span>
                  {stats.counted_lines} of {stats.total_lines} lines counted
                </span>
                <span>{progress}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-gray-200 dark:bg-white/10">
                <div className="h-2 rounded-full bg-blue-light-500" style={{ width: `${progress}%` }} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <Tile label="Count lines" value={stats.total_lines} />
              <Tile label="Pending" value={stats.pending_lines} tone="amber" />
              <Tile label="Not assigned" value={stats.unassigned_lines} tone={stats.unassigned_lines ? "red" : undefined} />
              <Tile label="Counters" value={stats.counters} tone="blue" />
              <Tile label="Open tasks" value={stats.open_tasks} />
              <Tile label="Found items" value={stats.found_lines} />
              <Tile label="Variance lines" value={hidden ? "Hidden" : stats.variance_lines ?? "-"} tone={stats.variance_lines ? "red" : undefined} />
              <Tile label="Net variance" value={hidden ? "Hidden" : formatMoney(stats.net_value)} tone={(stats.net_value || 0) < 0 ? "red" : "green"} />
            </div>
          </>
        )}
      </div>

      <div className={cx(cardCls, "p-5")}>
        <h4 className="mb-3 text-base font-semibold text-gray-900 dark:text-white">Scope</h4>
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-white/5">
              <tr>
                <th className="px-4 py-2 text-left font-semibold text-gray-600 dark:text-gray-300">Type</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-600 dark:text-gray-300">What is counted</th>
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {data.scope.map((row) => (
                <tr key={row.scope_id} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="whitespace-nowrap px-4 py-2 font-semibold">{scopeTypeLabel(row.scope_type)}</td>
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

      <div className={cx(cardCls, "p-5")}>
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-base font-semibold text-gray-900 dark:text-white">History</h4>
          {history.data && history.data.pagination.total > HISTORY_LIMIT && (
            <span className={helperCls}>
              Latest {HISTORY_LIMIT} of {history.data.pagination.total} entries
            </span>
          )}
        </div>
        {history.error && <ErrorBanner message={history.error} onRetry={history.reload} />}
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-white/5">
              <tr>
                {["When", "Action", "Status", "By", "Remarks"].map((head) => (
                  <th key={head} className="whitespace-nowrap px-4 py-2 text-left font-semibold text-gray-600 dark:text-gray-300">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {(history.data || history.lastData)?.data.map((row) => (
                <tr key={row.history_id} className="border-t border-gray-100 dark:border-gray-800">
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
            </tbody>
          </table>
        </div>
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
      <Toast toast={toast} onClose={clearToast} />
    </div>
  );
}
