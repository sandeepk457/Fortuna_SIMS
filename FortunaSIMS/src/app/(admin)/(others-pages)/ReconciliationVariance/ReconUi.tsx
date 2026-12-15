import { cx, formatMoney, formatPercent } from "@/components/cycle-count/ui";
import type { CcReconAction, CcReconDecision, CcReconLine } from "@/types/cycleCount";

export const HIDDEN = "Hidden";

const pill =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-linear-to-b from-white/55 to-white/0 px-2.5 py-1 text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] ring-1 ring-inset ring-current/20 dark:from-white/10 dark:shadow-none";
const flagCls = "inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-current/15";

const RECON_TONES: Record<string, string> = {
  Pending: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Accepted: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  Adjusted: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  Rejected: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

export const reconTone = (status: string) => RECON_TONES[status] || RECON_TONES.Pending;

export function ReconStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, reconTone(status))}>{status}</span>;
}

const TONE = {
  red: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  gray: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300",
  blue: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
};

export function Flag({ text, tone }: { text: string; tone: keyof typeof TONE }) {
  return <span className={cx(flagCls, TONE[tone])}>{text}</span>;
}

export function LineFlags({ line }: { line: CcReconLine }) {
  if (!line.show_system_qty) return <Flag text={HIDDEN} tone="gray" />;
  return (
    <div className="flex flex-wrap gap-1">
      {line.tolerance_breach ? <Flag text="Tolerance Breach" tone="red" /> : <Flag text="Within Limit" tone="gray" />}
      {line.high_value && <Flag text="High Value" tone="amber" />}
      {line.found_stock && <Flag text="Found Stock" tone="amber" />}
    </div>
  );
}

export function PercentPill({ line }: { line: CcReconLine }) {
  if (line.variance_percent === null) return null;
  const abs = Math.abs(line.variance_percent);
  const tone = line.tolerance_breach ? "red" : abs > Number(line.tolerance_percent) / 2 ? "amber" : "gray";
  return <Flag text={`${formatPercent(line.variance_percent)}%`} tone={tone} />;
}

export const valueText = (line: CcReconLine) => (line.show_system_qty ? formatMoney(line.variance_value) : HIDDEN);

export const recountReason = (line: CcReconLine) =>
  !line.show_system_qty ? HIDDEN : line.tolerance_breach ? "Over tolerance" : line.high_value ? "High value" : line.recount_round > 0 ? "Requested" : "-";

export const blockText = (line: CcReconLine) => {
  switch (line.decision_block) {
    case "recount_due":
      return "Recount due";
    case "open_task":
      return line.recount_task_number ? `In open task ${line.recount_task_number}` : "In an open count task";
    case "hidden":
      return "Hidden (blind count open)";
    case "plan_status":
      return `Plan ${line.plan_status}`;
    case "not_counted":
      return "Not counted yet";
    case "no_permission":
      return "View only";
    default:
      return "";
  }
};

export type Draft = { action: string; finalQty: string; reason: string; remarks: string };

export const initialDraft = (line: CcReconLine): Draft => ({
  action: line.reconciliation_action || "",
  finalQty: line.reconciliation_action === "Adjust" && line.final_qty !== null ? String(line.final_qty) : "",
  reason: line.variance_reason || "",
  remarks: line.reconciliation_remarks || "",
});

export const sameDraft = (a: Draft, b: Draft) =>
  a.action === b.action && a.reason === b.reason && a.remarks.trim() === b.remarks.trim() && (a.action !== "Adjust" || a.finalQty.trim() === b.finalQty.trim());

export const draftError = (line: CcReconLine, draft: Draft) => {
  if (!draft.action) return "Choose Accept, Adjust or Reject.";
  if (draft.action === "Adjust") {
    const qty = Number(draft.finalQty);
    if (draft.finalQty.trim() === "" || !Number.isFinite(qty) || qty < 0) return "Enter the adjusted qty (0 or more).";
  }
  if (!draft.reason && (draft.action !== "Accept" || line.reason_required)) return "Variance reason is required.";
  return null;
};

export const toDecision = (line: CcReconLine, draft: Draft): CcReconDecision => ({
  line_id: line.cycle_count_dtl_id,
  action: draft.action as CcReconAction,
  ...(draft.action === "Adjust" ? { final_qty: Number(draft.finalQty) } : {}),
  ...(draft.reason ? { variance_reason: draft.reason } : {}),
  ...(draft.remarks.trim() ? { remarks: draft.remarks.trim() } : {}),
});
