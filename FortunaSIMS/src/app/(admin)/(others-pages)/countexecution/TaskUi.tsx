import { barCls, cx, trackCls } from "@/components/cycle-count/ui";

export const modeTone = (mode: string) =>
  mode === "Blind"
    ? "bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300"
    : "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300";

export function ProgressBar({ value, wide }: { value: number; wide?: boolean }) {
  const pct = Math.min(Math.max(Number(value) || 0, 0), 100);
  return (
    <div className="flex items-center gap-2">
      <div className={cx(trackCls, "h-2", wide ? "flex-1" : "w-28")}>
        <div className={cx(barCls, "h-2")} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{pct}%</span>
    </div>
  );
}
