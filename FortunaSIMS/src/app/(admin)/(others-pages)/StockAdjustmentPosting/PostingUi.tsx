import { cx, formatDateTime } from "@/components/cycle-count/ui";
import type { CcPostBatch, CcPostLine } from "@/types/cycleCount";

const pill =
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-linear-to-b from-white/55 to-white/0 px-2.5 py-1 text-xs font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] ring-1 ring-inset ring-current/20 " +
  "before:size-1.5 before:shrink-0 before:rounded-full before:bg-current before:opacity-80 dark:from-white/10 dark:shadow-none";

const POST_TONES: Record<string, string> = {
  Ready: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300",
  Posted: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
  Failed: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  Skipped: "bg-gray-100 text-gray-700 dark:bg-white/10 dark:text-gray-300",
  Reversed: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  Reversal: "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
};

export const postTone = (status: string) => POST_TONES[status] || POST_TONES.Skipped;

export function PostStatusBadge({ status }: { status: string }) {
  return <span className={cx(pill, postTone(status))}>{status}</span>;
}

export const batchStatus = (b: CcPostBatch) => (b.batch_type === "REVERSAL" ? "Reversal" : b.reversed_by_batch_no ? "Reversed" : "Posted");

export const adjText = (type: string | null) => (type === "IN" ? "Stock Increase" : type === "OUT" ? "Stock Decrease" : "No change");

export const postedText = (l: CcPostLine) => (l.posted_by_name ? `${l.posted_by_name} • ${formatDateTime(l.posted_at)}` : formatDateTime(l.posted_at || l.plan_posted_at));

export function BatchLink({ no, onOpen }: { no: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="-my-1 inline-flex min-h-8 items-center rounded-lg px-0.5 text-xs font-semibold text-blue-light-600 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/40 dark:text-blue-light-300">
      {no}
    </button>
  );
}
