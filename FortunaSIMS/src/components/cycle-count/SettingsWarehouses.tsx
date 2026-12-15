"use client";

import { useState } from "react";
import { Copy, Pencil, Undo2 } from "lucide-react";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcSettings, CcWarehouseSettings } from "@/types/cycleCount";
import { ErrorBanner, NoticeBanner, SkeletonRows } from "./PageState";
import SettingsForm from "./SettingsForm";
import { btnOutline, btnRed, cx, formatMoney, helperCls, linkBtn, tableWrapCls, thSmCls, trCls } from "./ui";
import { useCcQuery } from "./useCcData";

type Props = { countModes: string[]; frequencies: string[] };
type Editing = { row: CcWarehouseSettings; initial: CcSettings };

const HEADS = ["Warehouse", "Uses", "Settings", "Actions"];

const describe = (settings: CcSettings) =>
  `${settings.tolerance_percent} % · ${formatMoney(settings.high_value_threshold)} · ${settings.max_recount_rounds} round(s) · ${settings.default_count_mode}`;

export default function SettingsWarehouses({ countModes, frequencies }: Props) {
  const list = useCcQuery("cc-settings-warehouses", (signal) => ccApi.warehouseSettings(signal).then((res) => res.data));
  const globalSettings = useCcQuery("cc-settings", (signal) => ccApi.settings(signal).then((res) => res.data));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = list.data || list.lastData || [];

  const startEdit = (row: CcWarehouseSettings) => {
    const initial = row.override || globalSettings.data;
    if (!initial) return;
    setNotice(null);
    setError(null);
    setConfirmId(null);
    setEditing({ row, initial });
  };

  const applyGlobal = async (row: CcWarehouseSettings) => {
    setBusyId(row.warehouse_id);
    setError(null);
    setNotice(null);
    try {
      await ccApi.removeWarehouseSettings(row.warehouse_id);
      setConfirmId(null);
      setNotice(`${row.warehouse_code} now uses the global settings.`);
      list.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  if (editing) {
    const { row } = editing;
    return (
      <div className="space-y-4">
        <div>
          <h4 className="text-base font-semibold text-gray-900 dark:text-white">
            Settings for {row.warehouse_code} - {row.warehouse_name}
          </h4>
          <p className={helperCls}>{row.override ? "This warehouse uses its own settings." : "Starts from the global settings. Save to give this warehouse its own settings."}</p>
        </div>
        <SettingsForm
          idPrefix="cc-wh-set"
          initial={editing.initial}
          countModes={countModes}
          frequencies={frequencies}
          submitLabel="Save warehouse settings"
          onCancel={() => setEditing(null)}
          onSubmit={async (input) => {
            await ccApi.saveWarehouseSettings(row.warehouse_id, input);
            setEditing(null);
            setNotice(`Settings saved for ${row.warehouse_code}.`);
            list.reload();
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && <NoticeBanner message={notice} />}
      {list.error && <ErrorBanner message={list.error} onRetry={list.reload} />}
      {globalSettings.error && <ErrorBanner message={globalSettings.error} onRetry={globalSettings.reload} />}
      {error && <ErrorBanner message={error} />}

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
            {list.loading && !rows.length && <SkeletonRows rows={3} cols={HEADS.length} />}
            {rows.map((row) => {
              const own = Boolean(row.override);
              const shown = row.override || globalSettings.data;
              const busy = busyId === row.warehouse_id;
              return (
                <tr key={row.warehouse_id} className={trCls}>
                  <td className="px-3 py-2.5">
                    <div className="whitespace-nowrap font-semibold">{row.warehouse_code}</div>
                    <div className="max-w-[200px] truncate text-xs text-gray-500 dark:text-gray-400" title={row.warehouse_name}>
                      {row.warehouse_name}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span
                      className={cx(
                        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset",
                        own
                          ? "bg-blue-light-50 text-blue-light-700 ring-blue-light-500/20 dark:bg-blue-light-500/15 dark:text-blue-light-200"
                          : "bg-gray-50 text-gray-600 ring-gray-200 dark:bg-white/5 dark:text-gray-300 dark:ring-white/10"
                      )}
                    >
                      {own ? "Own settings" : "Global"}
                    </span>
                  </td>
                  <td className={cx("px-3 py-2.5 text-xs", own ? "font-medium" : "text-gray-500 dark:text-gray-400")}>{shown ? describe(shown) : "-"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    {confirmId === row.warehouse_id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-gray-600 dark:text-gray-300">Use the global settings?</span>
                        <button type="button" className={cx(btnOutline, "min-h-9 px-3 py-1")} onClick={() => setConfirmId(null)} disabled={busy}>
                          Cancel
                        </button>
                        <button type="button" className={cx(btnRed, "min-h-9 px-3 py-1")} onClick={() => void applyGlobal(row)} disabled={busy}>
                          {busy ? "Please wait..." : "Use global"}
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-3">
                        {own ? (
                          <>
                            <button type="button" className={cx(linkBtn, "gap-1 text-blue-light-600 dark:text-blue-light-300")} onClick={() => startEdit(row)}>
                              <Pencil size={14} /> Edit
                            </button>
                            <button
                              type="button"
                              className={cx(linkBtn, "gap-1 text-red-600 dark:text-red-400")}
                              onClick={() => {
                                setNotice(null);
                                setError(null);
                                setConfirmId(row.warehouse_id);
                              }}
                            >
                              <Undo2 size={14} /> Use global
                            </button>
                          </>
                        ) : (
                          <button type="button" className={cx(linkBtn, "gap-1 text-blue-light-600 dark:text-blue-light-300")} onClick={() => startEdit(row)} disabled={!globalSettings.data}>
                            <Copy size={14} /> Override
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!list.loading && !list.error && rows.length === 0 && (
              <tr>
                <td colSpan={HEADS.length} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">
                  No active warehouses.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className={helperCls}>Settings: tolerance · high value threshold · recount rounds · count mode. Plans already created keep their own copy.</p>
    </div>
  );
}
