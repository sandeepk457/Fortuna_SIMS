import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { barCls, cx, trackCls } from "./ui";

export const STAT_BLUE = "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-300";
export const STAT_AMBER = "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300";

const glossPill =
  "bg-linear-to-b from-white/55 to-white/0 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] ring-1 ring-inset ring-current/20 dark:from-white/10 dark:shadow-none";
const valueCls = `rounded-full px-3 py-1 text-xs font-semibold tabular-nums tracking-[-0.02em] ${glossPill}`;
const tileCls =
  "flex min-h-12 w-full items-center gap-3 rounded-xl border border-gray-200/80 bg-white/80 px-3 py-2 text-left text-sm shadow-[0_1px_2px_rgba(16,24,40,0.04)] " +
  "transition-[border-color,box-shadow,background-color]! duration-200! dark:border-gray-800 dark:bg-white/[0.02]";
const tileHoverCls =
  "hover:border-blue-light-300 hover:bg-white hover:shadow-[0_10px_22px_-14px_rgba(0,95,153,0.55)]! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 " +
  "dark:hover:border-blue-light-500/40 dark:hover:bg-white/5";

export function StatLine({ label, value, tone }: { label: string; value: ReactNode; tone: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-gray-700 dark:text-gray-300">{label}</span>
      <span className={cx(valueCls, tone)}>{value}</span>
    </div>
  );
}

type TileProps = { label: string; value: ReactNode; tone: string; icon: LucideIcon; active?: boolean; onClick?: () => void };

export function StatTile({ label, value, tone, icon: Icon, active, onClick }: TileProps) {
  const body = (
    <>
      <span aria-hidden="true" className={cx("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", glossPill, tone)}>
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1 truncate font-normal text-gray-700 dark:text-gray-300">{label}</span>
      <span className={cx(valueCls, tone)}>{value}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cx(tileCls, tileHoverCls, active && "border-blue-light-400 bg-blue-light-25 dark:border-blue-light-500/50")}>
      {body}
    </button>
  ) : (
    <div className={tileCls}>{body}</div>
  );
}

export function StatMeter({ label, value, percent, tone }: { label: string; value: ReactNode; percent: number; tone: string }) {
  return (
    <div className="rounded-xl border border-gray-200/80 bg-white/80 px-3 py-2.5 dark:border-gray-800 dark:bg-white/[0.02]">
      <div className="flex items-center justify-between">
        <span className="text-gray-700 dark:text-gray-300">{label}</span>
        <span className={cx(valueCls, tone)}>{value}</span>
      </div>
      <div className={cx(trackCls, "mt-2 h-2")}>
        <div className={cx(barCls, "h-2")} style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }} />
      </div>
    </div>
  );
}
