import { cx } from "./ui";

const PLAN_TONES: Record<string, string> = {
  Draft: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-200",
  Released: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  "In Progress": "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Reconciled: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
  "Pending Approval": "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  Approved: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Posted: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  Closed: "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-gray-300",
};

const APPROVAL_TONES: Record<string, string> = {
  Pending: "bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-300",
  "On Hold": "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300",
  Approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  Rejected: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
};

const pill = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold";

export function PlanStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, PLAN_TONES[status] || PLAN_TONES.Draft)}>{status}</span>;
}

export function ApprovalBadge({ status }: { status: string | null }) {
  if (!status) return null;
  return <span className={cx(pill, APPROVAL_TONES[status] || APPROVAL_TONES.Pending)}>Approval: {status}</span>;
}
