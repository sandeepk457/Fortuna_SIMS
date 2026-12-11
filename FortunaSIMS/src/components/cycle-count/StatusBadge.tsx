import { BadgeCheck, BookCheck, CircleDot, FilePenLine, Hourglass, Lock, Scale, Send, Timer, type LucideIcon } from "lucide-react";
import { cx } from "./ui";

const PLAN_TONES: Record<string, string> = {
  Draft: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200",
  Released: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  "In Progress": "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Reconciled: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  "Pending Approval": "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  Approved: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Posted: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  Closed: "bg-slate-600 text-white dark:bg-slate-500/30 dark:text-slate-100",
};

const APPROVAL_TONES: Record<string, string> = {
  Pending: "bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-300",
  "On Hold": "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300",
  Approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  Rejected: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
};

const ASSIGN_TONES: Record<string, string> = {
  "Not Assigned": "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200",
  "Partially Assigned": "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  "Fully Assigned": "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
};

const TASK_TONES: Record<string, string> = {
  Assigned: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  "In Progress": "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Paused: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  Submitted: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Closed: "bg-slate-600 text-white dark:bg-slate-500/30 dark:text-slate-100",
  Cancelled: "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-gray-400",
};

const QUEUE_TONES: Record<string, string> = {
  Queued: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Assigned: TASK_TONES.Assigned,
  "In-Recount": TASK_TONES.Paused,
  Resolved: TASK_TONES.Submitted,
  Closed: "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-gray-300",
};

const SEVERITY_TONES: Record<string, string> = {
  Low: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200",
  Medium: "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  High: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Critical: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

const pill =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-linear-to-b from-white/55 to-white/0 px-2.5 py-1 text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] ring-1 ring-inset ring-current/20 " +
  "before:size-1.5 before:shrink-0 before:rounded-full before:bg-current before:opacity-80 dark:from-white/10 dark:shadow-none";

const PLAN_ICONS: Record<string, LucideIcon> = {
  Draft: FilePenLine,
  Released: Send,
  "In Progress": Timer,
  Reconciled: Scale,
  "Pending Approval": Hourglass,
  Approved: BadgeCheck,
  Posted: BookCheck,
  Closed: Lock,
};

export const planIcon = (status: string) => PLAN_ICONS[status] || CircleDot;

export const planTone = (status: string) => PLAN_TONES[status] || PLAN_TONES.Draft;

export function PlanStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, planTone(status))}>{status}</span>;
}

export function AssignStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, ASSIGN_TONES[status] || ASSIGN_TONES["Not Assigned"])}>{status}</span>;
}

export const taskTone = (status: string) => TASK_TONES[status] || TASK_TONES.Assigned;

export function TaskStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, taskTone(status))}>{status}</span>;
}

export const queueTone = (status: string) => QUEUE_TONES[status] || QUEUE_TONES.Closed;

export function QueueStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, queueTone(status))}>{status}</span>;
}

export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={cx(pill, SEVERITY_TONES[severity] || SEVERITY_TONES.Low)}>{severity}</span>;
}

export const approvalTone = (status: string) => APPROVAL_TONES[status] || APPROVAL_TONES.Pending;

export function ApprovalBadge({ status, bare = false }: { status: string | null; bare?: boolean }) {
  if (!status) return null;
  return <span className={cx(pill, approvalTone(status))}>{bare ? status : `Approval: ${status}`}</span>;
}
