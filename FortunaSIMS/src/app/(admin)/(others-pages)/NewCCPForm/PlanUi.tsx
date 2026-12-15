import type { ReactNode } from "react";
import { MapPin, Package, Tags, Warehouse, type LucideIcon } from "lucide-react";
import { cx, helperCls, toggleRowCls } from "@/components/cycle-count/ui";

const CHIP_TONES = {
  brand: "bg-brand-50 text-brand-600 ring-brand-500/15 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-400/20",
  blue: "bg-blue-light-50 text-blue-light-600 ring-blue-light-500/15 dark:bg-blue-light-500/15 dark:text-blue-light-300 dark:ring-blue-light-400/20",
  amber: "bg-amber-50 text-amber-700 ring-amber-500/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/20",
  red: "bg-red-50 text-red-600 ring-red-500/15 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/20",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20",
  gray: "bg-gray-50 text-gray-600 ring-gray-200 dark:bg-white/5 dark:text-gray-300 dark:ring-white/10",
  solid:
    "bg-linear-to-br from-brand-500 to-brand-700 text-white ring-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_22px_-10px_rgba(200,16,46,0.85)]",
  solidBlue:
    "bg-linear-to-br from-blue-light-500 to-blue-light-700 text-white ring-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_8px_16px_-8px_rgba(0,95,153,0.8)]",
} as const;

const CHIP_SIZES = {
  sm: "h-7 w-7 rounded-lg [&>svg]:size-3.5",
  md: "h-9 w-9 rounded-xl [&>svg]:size-[18px]",
  lg: "h-11 w-11 rounded-2xl sm:h-12 sm:w-12 [&>svg]:size-5 sm:[&>svg]:size-6",
} as const;

export type ChipTone = keyof typeof CHIP_TONES;

export const SCOPE_ICONS: Record<string, LucideIcon> = { BIN: MapPin, ITEM: Package, CATEGORY: Tags, WAREHOUSE: Warehouse };

export const kvRowCls = "flex justify-between gap-3 rounded-lg px-3 py-2 text-sm odd:bg-gray-50/90 dark:odd:bg-white/3";
export const zebraCls = "even:bg-gray-50/60 dark:even:bg-white/2";
export const countBadgeCls =
  "mb-1.5 inline-flex min-w-6 items-center justify-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-gray-600 dark:bg-white/10 dark:text-gray-300";

const sectionCls =
  "rounded-2xl border border-gray-200/80 bg-white/70 p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[border-color,box-shadow] duration-200 " +
  "hover:border-blue-light-200 hover:shadow-[0_12px_28px_-18px_rgba(0,95,153,0.45)] sm:p-5 dark:border-gray-800 dark:bg-white/2 dark:hover:border-blue-light-500/30";

export function IconChip({ icon: Icon, tone = "blue", size = "md", className }: { icon: LucideIcon; tone?: ChipTone; size?: keyof typeof CHIP_SIZES; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center ring-1 ring-inset motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-110",
        CHIP_SIZES[size],
        CHIP_TONES[tone],
        className
      )}
    >
      <Icon strokeWidth={2.1} />
    </span>
  );
}

export function Heading({
  icon,
  title,
  hint,
  tone = "blue",
  level = "h4",
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  hint?: ReactNode;
  tone?: ChipTone;
  level?: "h4" | "h5";
  className?: string;
}) {
  const Tag = level;
  return (
    <div className={cx("flex min-w-0 items-center gap-3", className)}>
      <IconChip icon={icon} tone={tone} />
      <div className="min-w-0">
        <Tag className={cx("font-semibold text-gray-900 dark:text-white", level === "h4" ? "text-base" : "text-sm")}>{title}</Tag>
        {hint && <p className={helperCls}>{hint}</p>}
      </div>
    </div>
  );
}

export function Section({ icon, title, tone = "blue", className, children }: { icon: LucideIcon; title: string; tone?: ChipTone; className?: string; children: ReactNode }) {
  return (
    <section className={cx(sectionCls, className)}>
      <div className="mb-4 flex items-center gap-2.5 border-b border-gray-100 pb-3 dark:border-gray-800">
        <IconChip icon={icon} tone={tone} size="sm" />
        <h5 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h5>
      </div>
      {children}
    </section>
  );
}

export function SettingRow({ icon, tone = "blue", title, hint, children }: { icon: LucideIcon; tone?: ChipTone; title: string; hint: string; children: ReactNode }) {
  return (
    <label className={cx(toggleRowCls, "group")}>
      <span className="flex min-w-0 items-center gap-3">
        <IconChip icon={icon} tone={tone} />
        <span className="min-w-0">
          <span className="block font-semibold text-gray-800 dark:text-white/90">{title}</span>
          <span className={cx(helperCls, "block")}>{hint}</span>
        </span>
      </span>
      {children}
    </label>
  );
}

export function HeroBackdrop() {
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-1 bg-linear-to-r from-brand-50/70 via-transparent to-blue-light-50/80 dark:from-brand-500/10 dark:to-blue-light-500/10"
      />
      <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-60 w-60 rounded-full bg-brand-500/10 blur-3xl dark:bg-brand-500/20" />
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/3 h-52 w-52 rounded-full bg-blue-light-500/10 blur-3xl" />
    </>
  );
}
