"use client";

import { useState } from "react";
import { ccApi } from "@/lib/cycleCountApi";
import type { CcSettingsHistoryRow } from "@/types/cycleCount";
import { ErrorBanner, SkeletonRows } from "./PageState";
import { cx, formatDateTime, pagerBtnCls, pagerCls, tableWrapCls, thSmCls, trCls } from "./ui";
import { useCcQuery } from "./useCcData";

const PAGE_SIZE = 10;
const HEADS = ["When", "Area", "For", "Changes", "By"];

const humanize = (text: string) => {
  const spaced = text.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const showValue = (value: unknown) => {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
};

const listChange = (key: string, before: unknown, after: unknown) => {
  const was = Array.isArray(before) ? before.map(String) : [];
  const now = Array.isArray(after) ? after.map(String) : [];
  const changes = [...now.filter((value) => !was.includes(value)).map((value) => `+${value}`), ...was.filter((value) => !now.includes(value)).map((value) => `−${value}`)];
  return changes.length ? [`${humanize(key)}: ${changes.join(", ")}`] : [];
};

const describeChanges = (row: CcSettingsHistoryRow) => {
  if (!row.new_values) return ["Removed."];
  const keys = [...new Set([...Object.keys(row.old_values || {}), ...Object.keys(row.new_values)])];
  return keys.flatMap((key) => {
    const before = row.old_values?.[key];
    const after = row.new_values?.[key];
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) return [];
    if (Array.isArray(before) || Array.isArray(after)) return listChange(key, before, after);
    return [`${humanize(key)}: ${showValue(before)} → ${showValue(after)}`];
  });
};

export default function SettingsHistory() {
  const [page, setPage] = useState(1);
  const history = useCcQuery(`cc-settings-history|${page}`, (signal) => ccApi.settingsHistory({ page, page_size: PAGE_SIZE }, signal));
  const shown = history.data || history.lastData;
  const rows = shown?.data || [];
  const paging = shown?.pagination;
  const totalPages = Math.max(paging?.totalPages || 1, 1);

  return (
    <div className="space-y-4">
      {history.error && <ErrorBanner message={history.error} onRetry={history.reload} />}
      <div className={tableWrapCls}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-white/5">
            <tr>
              {HEADS.map((head) => (
                <th key={head} className={cx(thSmCls, "px-3 text-gray-600 dark:text-gray-300")}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-gray-700 dark:text-gray-200">
            {history.loading && !rows.length && <SkeletonRows rows={4} cols={HEADS.length} />}
            {rows.map((row) => (
              <tr key={row.history_id} className={cx(trCls, history.loading && "opacity-60")}>
                <td className="whitespace-nowrap px-3 py-2.5 align-top">{formatDateTime(row.changed_at)}</td>
                <td className="whitespace-nowrap px-3 py-2.5 align-top font-semibold">{humanize(row.area)}</td>
                <td className="px-3 py-2.5 align-top">
                  {row.warehouse_code ? (
                    <>
                      <div className="whitespace-nowrap font-semibold">{row.warehouse_code}</div>
                      <div className="max-w-[160px] truncate text-xs text-gray-500 dark:text-gray-400" title={row.warehouse_name || ""}>
                        {row.warehouse_name}
                      </div>
                    </>
                  ) : (
                    row.ref_key || "All"
                  )}
                </td>
                <td className="px-3 py-2.5 align-top">
                  <ul className="space-y-0.5 text-xs">
                    {describeChanges(row).map((line) => (
                      <li key={line} className="wrap-break-word">{line}</li>
                    ))}
                  </ul>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 align-top">{row.changed_by_name || "-"}</td>
              </tr>
            ))}
            {!history.loading && !history.error && rows.length === 0 && (
              <tr>
                <td colSpan={HEADS.length} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">
                  No settings changes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className={cx(pagerCls, "mt-0!")}>
        <div className="text-gray-500 dark:text-gray-300">
          {paging && paging.total > 0
            ? `Showing ${(paging.page - 1) * paging.limit + 1} to ${Math.min(paging.page * paging.limit, paging.total)} of ${paging.total} changes`
            : "Showing 0 changes"}
        </div>
        <div className="flex items-center gap-2 dark:text-gray-200">
          <button type="button" disabled={page <= 1 || history.loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtnCls}>
            Previous
          </button>
          <span>
            Page {Math.min(page, totalPages)} of {totalPages}
          </span>
          <button type="button" disabled={page >= totalPages || history.loading} onClick={() => setPage((p) => p + 1)} className={pagerBtnCls}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
