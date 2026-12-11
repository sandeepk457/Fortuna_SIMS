"use client";

import { useState } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { TaskStatusBadge } from "@/components/cycle-count/StatusBadge";
import {
  barCls,
  cx,
  formatDate,
  helperCls,
  inputCls,
  labelCls,
  linkBtn,
  stickyEndCls,
  stickyEndHeadCls,
  subCardCls,
  tableWrapCls,
  thSmCls,
  trackCls,
  trCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcAssignment, CcCounter } from "@/types/cycleCount";

export type AssignmentChange = { from: CcAssignment; to: CcCounter | null; message: string };

type Pending = { kind: "remove" | "reassign"; row: CcAssignment } | null;

type Props = {
  planNumber: string;
  rows: CcAssignment[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  editable: boolean;
  counters: CcCounter[] | null;
  onChanged: (change: AssignmentChange) => void;
};

const HEADS = ["Counter", "Targets", "Lines", "Counted", "Status", "Due Date", "Progress"];

const targetLabel = (row: CcAssignment) => `${row.targets} ${row.assignment_type === "BIN" ? "bin(s)" : "item(s)"}`;

export default function CurrentAssignments({ planNumber, rows, loading, error, onRetry, editable, counters, onChanged }: Props) {
  const [pending, setPending] = useState<Pending>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const heads = editable ? [...HEADS, "Actions"] : HEADS;

  const open = (kind: "remove" | "reassign", row: CcAssignment) => {
    setActionError(null);
    setReassignTo("");
    setPending({ kind, row });
  };

  const run = async () => {
    if (!pending) return;
    const target = pending.kind === "reassign" ? counters?.find((user) => String(user.id) === reassignTo) || null : null;
    if (pending.kind === "reassign" && !target) {
      setActionError("Choose the new counter.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      const result = target
        ? await ccApi.reassignAssignment(pending.row.assignment_id, target.id)
        : await ccApi.cancelAssignment(pending.row.assignment_id);
      setPending(null);
      onChanged({ from: pending.row, to: target, message: result.message });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmProps = (() => {
    if (!pending) return null;
    const { kind, row } = pending;
    if (kind === "remove") {
      return {
        title: `Remove task for ${row.assigned_to_name}?`,
        message: `${targetLabel(row)} and ${row.lines_total} count line(s) go back to the unassigned pool and can be split again.`,
        confirmLabel: "Remove task",
        tone: "red" as const,
      };
    }
    const candidates = (counters || []).filter((user) => user.id !== row.assigned_user_id);
    return {
      title: `Reassign task of ${row.assigned_to_name}?`,
      message: (
        <div className="space-y-3">
          <p>
            Move {targetLabel(row)} ({row.lines_total} count lines) to another counter. This works only before counting starts.
          </p>
          <div>
            <label className={labelCls} htmlFor="ccp-reassign-to">
              New counter <span className="text-brand-500">*</span>
            </label>
            <select id="ccp-reassign-to" className={inputCls} value={reassignTo} disabled={!counters} onChange={(event) => setReassignTo(event.target.value)}>
              <option value="">{counters ? "Select counter" : "Loading users..."}</option>
              {candidates.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                  {user.employee_id ? ` (${user.employee_id})` : ""} · {user.role}
                </option>
              ))}
            </select>
          </div>
        </div>
      ),
      confirmLabel: "Reassign",
      tone: "blue" as const,
    };
  })();

  return (
    <div className={subCardCls}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Current Assignments</h4>
        <Link href={`/countexecution?search=${encodeURIComponent(planNumber)}`} className={cx(linkBtn, "text-sm text-blue-light-600 dark:text-blue-light-300")}>
          Open in Count Execution
        </Link>
      </div>
      <p className={helperCls}>Remove works until the task has counted lines. Reassign also needs Allow Reassign and a task that has not started.</p>

      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} onRetry={onRetry} />
        </div>
      )}

      <div className={cx(tableWrapCls, "mt-3")}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-white/5">
            <tr>
              {heads.map((head) => (
                <th
                  key={head}
                  className={cx(
                    thSmCls,
                    "text-gray-600 dark:text-gray-300",
                    head === "Lines" || head === "Counted" ? "px-2" : "px-2.5",
                    head === "Actions" && stickyEndHeadCls
                  )}
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-gray-700 dark:text-gray-200">
            {rows.map((row) => {
              const progress = row.lines_total ? Math.round((row.lines_counted / row.lines_total) * 100) : 0;
              const labels = row.target_labels.join(", ");
              return (
                <tr key={row.assignment_id} className={cx(trCls, loading && "opacity-60")}>
                  <td className="px-2.5 py-2">
                    <div className="whitespace-nowrap font-semibold">{row.assigned_to_name}</div>
                    {row.task_number && <div className="whitespace-nowrap text-xs font-semibold text-blue-light-600 dark:text-blue-light-300">{row.task_number}</div>}
                    <div className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">{[row.employee_id, row.phone].filter(Boolean).join(" • ") || "-"}</div>
                    {row.recount_round > 0 && <div className="text-xs text-amber-600 dark:text-amber-400">Recount round {row.recount_round}</div>}
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="whitespace-nowrap font-semibold">{targetLabel(row)}</div>
                    {labels && (
                      <div className="max-w-[120px] truncate text-xs text-gray-500 dark:text-gray-400" title={labels}>
                        {labels}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{row.lines_total}</td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{row.lines_counted}</td>
                  <td className="px-2.5 py-2">
                    <TaskStatusBadge status={row.assignment_status} />
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-2">{formatDate(row.due_date)}</td>
                  <td className="min-w-[88px] px-2.5 py-2">
                    <div className="flex items-center gap-2">
                      <div className={cx(trackCls, "h-1.5 flex-1")}>
                        <div className={cx(barCls, "h-1.5")} style={{ width: `${progress}%` }} />
                      </div>
                      <span className="text-xs font-semibold tabular-nums">{progress}%</span>
                    </div>
                  </td>
                  {editable && (
                    <td className={cx(stickyEndCls, "whitespace-nowrap px-2.5 py-2")}>
                      <div className="flex gap-3">
                        {row.can_reassign && (
                          <button type="button" className={cx(linkBtn, "text-blue-light-600 dark:text-blue-light-300")} onClick={() => open("reassign", row)}>
                            Reassign
                          </button>
                        )}
                        {row.can_cancel && (
                          <button type="button" className={cx(linkBtn, "text-red-600 dark:text-red-400")} onClick={() => open("remove", row)}>
                            Remove
                          </button>
                        )}
                        {!row.can_reassign && !row.can_cancel && <span className="text-xs text-gray-400 dark:text-gray-500">-</span>}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}

            {rows.length === 0 && (
              <tr>
                <td colSpan={heads.length} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">
                  <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-xl bg-blue-light-50 text-blue-light-500 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/10 dark:text-blue-light-300">
                    <UserPlus size={18} />
                  </div>
                  No counters assigned yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {confirmProps && (
        <ConfirmDialog open busy={busy} error={actionError} onClose={() => setPending(null)} onConfirm={() => void run()} {...confirmProps} />
      )}
    </div>
  );
}
