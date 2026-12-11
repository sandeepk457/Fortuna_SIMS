"use client";

import { useEffect, useEffectEvent, type ReactNode } from "react";
import { brandBarCls, cx, formatMoney, formatQty } from "@/components/cycle-count/ui";

type Rules = { tolerance_percent: number; high_value_threshold: number; max_recount_rounds: number };

export const rulesText = (r: Rules) =>
  `Tolerance ${r.tolerance_percent} % • High-value ${Number(r.high_value_threshold) > 0 ? formatMoney(r.high_value_threshold) : "off"} • Max ${r.max_recount_rounds} round(s)`;

export const qtyTone = (value: number | null) =>
  value === null ? "text-gray-400 dark:text-gray-500" : value < 0 ? "text-brand-600 dark:text-brand-300" : value > 0 ? "text-teal-700 dark:text-teal-300" : "";

export const signedQty = (value: number | null, hidden: string) => (value === null ? hidden : `${value > 0 ? "+" : ""}${formatQty(value)}`);

export function SummaryRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-gray-600 dark:text-gray-400">{label}</span>
      <span className="min-w-0 break-words text-right font-semibold text-gray-900 dark:text-white/90">{value}</span>
    </div>
  );
}

type ShellProps = { titleId: string; title: string; subtitle?: ReactNode; badges?: ReactNode; busy?: boolean; onClose: () => void; children: ReactNode; footer: ReactNode };

export function RecountDialog({ titleId, title, subtitle, badges, busy, onClose, children, footer }: ShellProps) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !busy) onClose();
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <div className="fixed inset-0 z-99999 bg-gray-900/50">
      <div className="h-full w-full overflow-y-auto">
        <div className="flex min-h-full w-full items-start justify-center sm:items-center sm:px-6 sm:py-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="flex h-dvh w-full max-w-6xl animate-[fortunaFadeIn_200ms_ease-out] flex-col bg-white shadow-[0_32px_80px_-28px_rgba(0,95,153,0.55)] ring-1 ring-black/5 sm:h-[min(92dvh,64rem)] sm:rounded-2xl dark:bg-gray-900 dark:ring-white/10"
          >
            <div className={cx(brandBarCls, "flex items-start justify-between gap-3 border-b border-gray-200 bg-linear-to-b from-blue-light-25 to-white px-4 pb-4 pt-5 sm:rounded-t-2xl sm:px-5 dark:border-gray-800 dark:from-white/[0.04] dark:to-transparent")}>
              <div className="min-w-0">
                <h3 id={titleId} className="truncate text-lg font-semibold text-gray-800 dark:text-white">
                  {title}
                </h3>
                {subtitle && <p className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>}
                {badges && <div className="mt-2 flex flex-wrap items-center gap-2">{badges}</div>}
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-300 dark:hover:bg-white/5"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
            <div className="border-t border-gray-200 bg-white px-4 py-4 sm:rounded-b-2xl sm:px-5 dark:border-gray-800 dark:bg-gray-900">{footer}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
