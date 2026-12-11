"use client";

import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import { ErrorBanner, NoAccess } from "@/components/cycle-count/PageState";
import { PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import {
  avatarCls,
  brandBarCls,
  btnOutline,
  btnRed,
  countTypeLabel,
  cx,
  errorTextCls,
  formatDate,
  helperCls,
  initials,
  inputCls,
  labelCls,
  scopeKindLabel,
  scopeSummary,
  segIdleCls,
  segOnCls,
  subCardCls,
  switchCls,
  todayISO,
  toggleRowCls,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcAssignment, CcAssignmentStatus, CcCounter, CcMe, CcPlanListRow } from "@/types/cycleCount";
import CurrentAssignments, { type AssignmentChange } from "./CurrentAssignments";
import TargetPicker, { EMPTY_PICK, type PickSelection } from "./TargetPicker";

const MAX_REMARKS = 500;
const CANCELLED: CcAssignmentStatus = "Cancelled";
const MODES = [
  { key: "split", label: "Even split" },
  { key: "pick", label: "Pick specific" },
] as const;

type Mode = (typeof MODES)[number]["key"];
type Assignee = Pick<CcCounter, "id" | "name">;
type Notify = (tone: "success" | "error", text: string) => void;
type CounterList = { data: CcCounter[]; roles: string[] };
type Setup = { role: string; due_date: string; max_per_user: string; allow_reassign: boolean; remarks: string };

const openAssignees = (rows: CcAssignment[]): Assignee[] =>
  rows
    .filter((row) => row.recount_round === 0 && row.assignment_status !== CANCELLED)
    .map((row) => ({ id: row.assigned_user_id, name: row.assigned_to_name }));

function SummaryRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-600 dark:text-gray-400">{label}</span>
      <span className="text-right font-semibold text-gray-900 dark:text-white/90">{value}</span>
    </div>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-gray-200 bg-gray-50/80 px-4 py-3 sm:rounded-b-2xl sm:px-5 sm:py-4 dark:border-gray-800 dark:bg-white/[0.02]">
      <div className="flex flex-col items-center justify-between gap-2 sm:flex-row">{children}</div>
    </div>
  );
}

type BodyProps = {
  plan: CcPlanListRow;
  editable: boolean;
  readOnlyReason: string;
  rows: CcAssignment[];
  rowsLoading: boolean;
  rowsError: string | null;
  reloadRows: () => void;
  counters: CounterList | null;
  countersError: string | null;
  reloadCounters: () => void;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onSaved: (planId: string, message: string) => void;
  onChanged: () => void;
  notify: Notify;
};

function AssignmentBody({
  plan,
  editable,
  readOnlyReason,
  rows,
  rowsLoading,
  rowsError,
  reloadRows,
  counters,
  countersError,
  reloadCounters,
  saving,
  setSaving,
  onClose,
  onSaved,
  onChanged,
  notify,
}: BodyProps) {
  const [setup, setSetup] = useState<Setup>({ role: "", due_date: "", max_per_user: "0", allow_reassign: true, remarks: "" });
  const [selected, setSelected] = useState<Assignee[]>(() => openAssignees(rows));
  const [userSearch, setUserSearch] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [mode, setMode] = useState<Mode>("split");
  const [pickUser, setPickUser] = useState<Assignee | null>(null);
  const [pick, setPick] = useState<PickSelection>(EMPTY_PICK);
  const [pickVersion, setPickVersion] = useState(0);

  const picking = mode === "pick";
  const isBin = plan.assignment_type === "BIN";
  const nothingLeft = plan.unassigned_targets === 0 && plan.unassigned_lines === 0;
  const today = todayISO();
  const minDue = plan.plan_date > today ? plan.plan_date : today;
  const roles = counters?.roles || [];
  const role = setup.role || roles[0] || "";
  const term = userSearch.trim().toLowerCase();
  const users = (counters?.data || []).filter(
    (user) =>
      (!role || user.role === role) &&
      (!term || [user.name, user.employee_id, user.phone].some((value) => (value || "").toLowerCase().includes(term)))
  );
  const chosen = picking ? (pickUser ? [pickUser] : []) : selected;
  const errors = {
    assignees: picking ? (pickUser ? "" : "Select one counter for the picked work.") : selected.length ? "" : "Select at least one assignee.",
    due_date: !setup.due_date
      ? ""
      : setup.due_date < today
        ? "Due date cannot be in the past."
        : setup.due_date < plan.plan_date
          ? `Due date can't be before the plan date (${formatDate(plan.plan_date)}).`
          : "",
    targets:
      picking && !pick.ids.length && !(isBin && pick.zoneId) ? (isBin ? "Tick bins, or choose a zone or rack." : "Tick at least one item.") : "",
  };

  const set = <K extends keyof Setup>(key: K, value: Setup[K]) => setSetup((current) => ({ ...current, [key]: value }));

  const toggle = (user: Assignee) => {
    if (picking) {
      setPickUser((current) => (current?.id === user.id ? null : { id: user.id, name: user.name }));
      return;
    }
    setSelected((current) =>
      current.some((item) => item.id === user.id) ? current.filter((item) => item.id !== user.id) : [...current, { id: user.id, name: user.name }]
    );
  };

  const applyChange = (change: AssignmentChange) => {
    if (change.from.recount_round === 0) {
      setSelected((current) => {
        const rest = current.filter((item) => item.id !== change.from.assigned_user_id && item.id !== change.to?.id);
        return change.to ? [...rest, { id: change.to.id, name: change.to.name }] : rest;
      });
    }
    notify("success", change.message);
    reloadRows();
    onChanged();
  };

  const savePick = async (counter: Assignee) => {
    const result = await ccApi.createAssignment(plan.cycle_count_id, {
      assignment_type: plan.assignment_type,
      assigned_user_id: counter.id,
      ...(pick.ids.length
        ? isBin
          ? { bin_ids: pick.ids }
          : { item_ids: pick.ids }
        : { zone_id: pick.zoneId || undefined, rack_id: pick.rackId || undefined }),
      due_date: setup.due_date || undefined,
      remarks: setup.remarks.trim() || undefined,
      allow_reassign: setup.allow_reassign,
    });
    setSelected((current) => (current.some((item) => item.id === counter.id) ? current : [...current, counter]));
    setPick(EMPTY_PICK);
    setPickVersion((value) => value + 1);
    setSubmitted(false);
    notify("success", result.message);
    reloadRows();
    onChanged();
  };

  const save = async () => {
    setSubmitted(true);
    if (errors.assignees || errors.due_date || errors.targets || saving || nothingLeft) return;
    setSaving(true);
    try {
      if (picking && pickUser) {
        await savePick(pickUser);
        return;
      }
      const result = await ccApi.splitAssignments(plan.cycle_count_id, {
        assigned_user_ids: selected.map((user) => user.id),
        due_date: setup.due_date || undefined,
        remarks: setup.remarks.trim() || undefined,
        max_per_user: Number(setup.max_per_user || 0),
        allow_reassign: setup.allow_reassign,
      });
      onSaved(plan.cycle_count_id, result.message);
    } catch (error) {
      notify("error", errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        <div className={cx("grid grid-cols-1 gap-5", editable && "lg:grid-cols-2")}>
          <div className="min-w-0 space-y-4">
            {editable ? (
              <div className={subCardCls}>
                <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Assignment Setup</h4>
                <div
                  role="radiogroup"
                  aria-label="Assignment mode"
                  className="mt-3 inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-gray-200/80 bg-gray-50/80 p-1 shadow-[inset_0_1px_2px_rgba(16,24,40,0.05)] dark:border-gray-800 dark:bg-white/[0.03]"
                >
                  {MODES.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      role="radio"
                      aria-checked={mode === item.key}
                      className={mode === item.key ? segOnCls : segIdleCls}
                      onClick={() => {
                        setMode(item.key);
                        setSubmitted(false);
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <p className={cx(helperCls, "mt-2")}>
                  {picking
                    ? `Save gives the picked ${isBin ? "bins" : "items"} to one counter. The popup stays open for the next counter.`
                    : "Save splits the plan's unassigned bins / items evenly across the selected users."}
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="ccp-role">Role Type</label>
                    <select id="ccp-role" className={inputCls} value={role} disabled={!roles.length} onChange={(event) => set("role", event.target.value)}>
                      {!roles.length && <option value="">{counters ? "No active counters" : "Loading..."}</option>}
                      {roles.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </select>
                    <p className={cx(helperCls, "mt-1")}>Filters the user list.</p>
                  </div>

                  <div>
                    <label className={labelCls} htmlFor="ccp-due">Due Date</label>
                    <input
                      id="ccp-due"
                      type="date"
                      min={minDue}
                      className={cx(inputCls, submitted && errors.due_date && "border-red-400")}
                      value={setup.due_date}
                      onChange={(event) => set("due_date", event.target.value)}
                    />
                    {submitted && errors.due_date ? (
                      <p className={errorTextCls}>{errors.due_date}</p>
                    ) : (
                      <p className={cx(helperCls, "mt-1")}>Optional due date for counters (from {formatDate(minDue)}).</p>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="ccp-max">Max Tasks per User</label>
                    <input
                      id="ccp-max"
                      inputMode="numeric"
                      className={inputCls}
                      value={setup.max_per_user}
                      placeholder="0 = no limit"
                      disabled={picking}
                      onChange={(event) => set("max_per_user", event.target.value.replace(/[^\d]/g, ""))}
                    />
                    <p className={cx(helperCls, "mt-1")}>{picking ? "Used by Even split only." : "Optional: workload balancing (bins / items per user)."}</p>
                  </div>

                  <label className={cx(toggleRowCls, "flex-wrap gap-x-3 gap-y-2")}>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-gray-800 dark:text-white/90">Allow Reassign</span>
                      <span className={helperCls}>The task can move to another counter before counting starts.</span>
                    </span>
                    <input
                      type="checkbox"
                      className={switchCls}
                      checked={setup.allow_reassign}
                      onChange={(event) => set("allow_reassign", event.target.checked)}
                    />
                  </label>
                </div>

                <div className="mt-3">
                  <label className={labelCls} htmlFor="ccp-remarks">Remarks (Optional)</label>
                  <textarea
                    id="ccp-remarks"
                    maxLength={MAX_REMARKS}
                    className={cx(inputCls, "min-h-[90px] resize-y")}
                    value={setup.remarks}
                    onChange={(event) => set("remarks", event.target.value)}
                    placeholder="Instructions for counters (e.g., follow blind count rules)."
                  />
                </div>
              </div>
            ) : (
              <NoAccess message={readOnlyReason} />
            )}

            <div className={subCardCls}>
              <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Assignment Summary</h4>
              <div className="mt-3 space-y-2 text-sm">
                <SummaryRow label="Plan No" value={plan.count_number} />
                <SummaryRow label="Warehouse" value={`${plan.warehouse_code} • ${plan.warehouse_name}`} />
                {editable && <SummaryRow label="Role" value={role || "-"} />}
                <SummaryRow label="Scope" value={`${scopeKindLabel(plan.scope_kind)}: ${scopeSummary(plan)}`} />
                {editable && <SummaryRow label="Mode" value={MODES.find((item) => item.key === mode)?.label} />}
                <SummaryRow label="Assignees" value={String(chosen.length)} />
                {editable && <SummaryRow label="Due Date" value={formatDate(setup.due_date)} />}
                <SummaryRow label="Mobile Push" value="Phase-2" />
              </div>
              {editable && (
                <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <span className="font-semibold">Next:</span> Save → create tasks → counters execute on Web/Mobile → reconciliation.
                </div>
              )}
            </div>
          </div>

          <div className={cx("min-w-0 space-y-4", !editable && "hidden")}>
            {editable && (
              <div className={subCardCls}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Select Assignees</h4>
                    <p className={helperCls}>All active counters (users are not linked to warehouses yet). Search supported.</p>
                  </div>
                  <button type="button" className={btnOutline} onClick={() => (picking ? setPickUser(null) : setSelected([]))}>
                    Clear
                  </button>
                </div>

                <div className="mt-3">
                  <label className={labelCls} htmlFor="ccp-user-search">User Search</label>
                  <input
                    id="ccp-user-search"
                    className={inputCls}
                    placeholder="Search name / id / mobile"
                    maxLength={100}
                    value={userSearch}
                    onChange={(event) => setUserSearch(event.target.value)}
                  />
                </div>

                {countersError && (
                  <div className="mt-3">
                    <ErrorBanner message={countersError} onRetry={reloadCounters} />
                  </div>
                )}

                <div className="custom-scrollbar mt-3 grid max-h-[19.5rem] grid-cols-1 content-start gap-2 overflow-y-auto overscroll-contain p-0.5 pb-6 [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.75rem),transparent)]">
                  {users.map((user) => {
                    const checked = chosen.some((item) => item.id === user.id);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggle(user)}
                        className={cx(
                          "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color,box-shadow]! duration-200! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50",
                          checked
                            ? "border-blue-light-500 bg-blue-light-25 shadow-[inset_3px_0_0_#005F99,0_8px_18px_-14px_rgba(0,95,153,0.7)] dark:border-blue-light-400/60 dark:bg-blue-light-500/10"
                            : "border-gray-200 bg-white/70 hover:border-blue-light-300 hover:bg-blue-light-25/70 hover:shadow-[0_8px_18px_-14px_rgba(0,95,153,0.6)]! dark:border-gray-800 dark:bg-white/[0.02] dark:hover:bg-white/5"
                        )}
                      >
                        <span aria-hidden="true" data-initials={initials(user.name)} className={cx(avatarCls, "size-9 text-xs")} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-gray-900 dark:text-white/90">{user.name}</div>
                          <div className="truncate text-xs text-gray-500 dark:text-gray-400">
                            {[user.employee_id, user.phone].filter(Boolean).join(" • ") || "-"}
                          </div>
                        </div>
                        <div
                          className={cx(
                            "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
                            checked
                              ? "bg-blue-light-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]"
                              : "bg-gray-100 text-gray-700 ring-1 ring-inset ring-gray-200 dark:bg-white/10 dark:text-gray-200 dark:ring-white/10"
                          )}
                        >
                          {checked ? <Check size={13} strokeWidth={3} /> : <Plus size={13} />}
                          {checked ? "Selected" : "Select"}
                        </div>
                      </button>
                    );
                  })}

                  {counters && users.length === 0 && (
                    <div className="rounded-xl border border-gray-200 p-4 text-sm text-gray-500 dark:border-gray-800 dark:text-gray-400">
                      {term ? "No users match this search." : "No active users for this role."}
                    </div>
                  )}
                  {!counters &&
                    !countersError &&
                    Array.from({ length: 3 }, (_, index) => (
                      <div key={index} className="flex animate-pulse items-center gap-3 rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                        {index === 0 && <span className="sr-only">Loading users...</span>}
                        <div className="size-9 shrink-0 rounded-full bg-gray-200 dark:bg-white/10" />
                        <div className="flex-1 space-y-2">
                          <div className="h-3 w-2/5 rounded bg-gray-200 dark:bg-white/10" />
                          <div className="h-2.5 w-3/5 rounded bg-gray-100 dark:bg-white/5" />
                        </div>
                      </div>
                    ))}
                </div>

                <div className="mt-4 rounded-xl border border-gray-200 bg-white/70 p-3 dark:border-gray-800 dark:bg-white/[0.02]">
                  <div className="text-sm font-semibold text-gray-800 dark:text-white">Selected</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {chosen.length === 0 ? (
                      <span className="text-sm text-gray-500 dark:text-gray-400">No assignees selected.</span>
                    ) : (
                      chosen.map((user) => (
                        <span
                          key={user.id}
                          className="inline-flex items-center gap-2 rounded-full bg-blue-light-50 py-1 pl-1 pr-1.5 text-xs font-semibold text-blue-light-700 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/15 dark:text-blue-light-300"
                        >
                          <span aria-hidden="true" data-initials={initials(user.name)} className={cx(avatarCls, "size-6 text-[10px]")} />
                          {user.name}
                          <button
                            type="button"
                            className="-my-1 inline-flex min-h-7 min-w-7 items-center justify-center rounded-full hover:bg-blue-light-100 dark:hover:bg-white/10"
                            onClick={() => toggle(user)}
                            aria-label={`Remove ${user.name}`}
                          >
                            ✕
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  {submitted && errors.assignees ? (
                    <p className={errorTextCls}>{errors.assignees}</p>
                  ) : (
                    <p className={cx(helperCls, "mt-2")}>
                      {picking ? "One counter gets the picked work." : "Un-ticking a user does not remove an existing task; use Remove in Current Assignments."}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {editable && picking && (
          <div className="mt-5">
            <TargetPicker plan={plan} selection={pick} error={submitted ? errors.targets : ""} version={pickVersion} onChange={setPick} />
          </div>
        )}

        <div className="mt-5">
          <CurrentAssignments
            planNumber={plan.count_number}
            rows={rows}
            loading={rowsLoading}
            error={rowsError}
            onRetry={reloadRows}
            editable={editable}
            counters={counters?.data || null}
            onChanged={applyChange}
          />
        </div>
      </div>

      <Footer>
        <button type="button" className={btnOutline} onClick={onClose} disabled={saving}>
          {editable ? "Cancel" : "Close"}
        </button>
        {editable && (
          <div className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row">
            {nothingLeft && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <Check size={14} strokeWidth={3} aria-hidden="true" /> All work is assigned
              </span>
            )}
            <button type="button" className={cx(btnRed, "w-full sm:w-auto")} onClick={() => void save()} disabled={saving || nothingLeft}>
              {saving ? "Saving..." : "Save Assignment"}
            </button>
          </div>
        )}
      </Footer>
    </>
  );
}

type Props = {
  plan: CcPlanListRow;
  me: CcMe;
  onClose: () => void;
  onSaved: (planId: string, message: string) => void;
  onChanged: () => void;
  notify: Notify;
};

export default function AssignmentDialog({ plan, me, onClose, onSaved, onChanged, notify }: Props) {
  const editable = me.permissions.manage && plan.actions.assign;
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<CcAssignment[] | null>(null);
  const assignments = useCcQuery(`assignments|${plan.cycle_count_id}`, (signal) =>
    ccApi.assignments(plan.cycle_count_id, signal).then((r) => {
      setRows(r.data);
      return r.data;
    })
  );
  const counters = useCcQuery<CounterList>(editable ? "cc-counters" : null, (signal) =>
    ccApi.counters(signal).then((r) => ({ data: r.data, roles: r.roles }))
  );
  const readOnlyReason = me.permissions.manage
    ? `${plan.count_number} is ${plan.count_status}, so its assignments cannot be changed.`
    : `You can view assignments. Assigning counters needs a manager role (you are signed in as ${me.role}).`;

  return (
    <div className="fixed inset-0 z-99999 bg-gray-900/50">
      <div className="h-full w-full overflow-y-auto">
        <div className="flex min-h-full w-full items-start justify-center sm:items-center sm:px-6 sm:py-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ccp-assign-title"
            className="flex h-dvh w-full max-w-5xl animate-[fortunaFadeIn_200ms_ease-out] flex-col bg-white shadow-[0_32px_80px_-28px_rgba(0,95,153,0.55)] ring-1 ring-black/5 sm:h-[min(92dvh,64rem)] sm:rounded-2xl dark:bg-gray-900 dark:ring-white/10"
          >
            <div className={cx(brandBarCls, "flex items-start justify-between gap-3 border-b border-gray-200 bg-linear-to-b from-blue-light-25 to-white px-4 pb-4 pt-5 sm:rounded-t-2xl sm:px-5 dark:border-gray-800 dark:from-white/[0.04] dark:to-transparent")}>
              <div className="min-w-0">
                <h3 id="ccp-assign-title" className="truncate text-lg font-semibold text-gray-800 dark:text-white">
                  Assign Users • {plan.count_number}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Warehouse: <span className="font-semibold">{plan.warehouse_code}</span> • {plan.warehouse_name} • Scope:{" "}
                  <span className="font-semibold">{scopeKindLabel(plan.scope_kind)}</span> ({scopeSummary(plan)})
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex rounded-full bg-blue-light-500 px-3 py-1 text-xs font-semibold text-white">{countTypeLabel(plan.count_type)}</span>
                  <PlanStatusBadge status={plan.count_status} />
                  <span className="inline-flex rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 dark:bg-white/10 dark:text-gray-200">
                    {plan.count_mode} Count
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-300 dark:hover:bg-white/5"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            {rows ? (
              <AssignmentBody
                plan={plan}
                editable={editable}
                readOnlyReason={readOnlyReason}
                rows={rows}
                rowsLoading={assignments.loading}
                rowsError={assignments.error}
                reloadRows={assignments.reload}
                counters={counters.data || counters.lastData}
                countersError={counters.error}
                reloadCounters={counters.reload}
                saving={saving}
                setSaving={setSaving}
                onClose={onClose}
                onSaved={onSaved}
                onChanged={onChanged}
                notify={notify}
              />
            ) : (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
                  {assignments.error ? (
                    <ErrorBanner message={assignments.error} onRetry={assignments.reload} />
                  ) : (
                    <div className="h-64 animate-pulse rounded-2xl bg-gray-100 dark:bg-white/5" />
                  )}
                </div>
                <Footer>
                  <button type="button" className={btnOutline} onClick={onClose}>
                    Cancel
                  </button>
                </Footer>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
