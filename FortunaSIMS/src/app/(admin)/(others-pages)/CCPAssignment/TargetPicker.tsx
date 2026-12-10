"use client";

import { useEffect, useState } from "react";
import { LayoutGrid, Rows3, Search } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnGhost, cx, errorTextCls, helperCls, inputCls, labelCls, pagerBtnCls, subCardCls } from "@/components/cycle-count/ui";
import { ccApi } from "@/lib/cycleCountApi";
import type { CcPlanListRow } from "@/types/cycleCount";

export type PickSelection = { ids: string[]; zoneId: string; rackId: string };
export const EMPTY_PICK: PickSelection = { ids: [], zoneId: "", rackId: "" };

type Row = { id: string; title: string; detail: string; lines: number };
type Page = { rows: Row[]; total: number; totalPages: number };

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 400;
const fieldIconCls = "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400";

type Props = {
  plan: CcPlanListRow;
  selection: PickSelection;
  error?: string;
  version: number;
  onChange: (next: PickSelection) => void;
};

export default function TargetPicker({ plan, selection, error, version, onChange }: Props) {
  const isBin = plan.assignment_type === "BIN";
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const zones = useCcQuery(isBin ? `zones|${plan.warehouse_id}` : null, (signal) => ccApi.zones(plan.warehouse_id, signal).then((r) => r.data));
  const racks = useCcQuery(isBin && selection.zoneId ? `racks|${selection.zoneId}` : null, (signal) => ccApi.racks(selection.zoneId, signal).then((r) => r.data));
  const query = { only_unassigned: true, zone_id: selection.zoneId, rack_id: selection.rackId, search, page, limit: PAGE_SIZE };
  const targets = useCcQuery<Page>(`pick|${plan.cycle_count_id}|${version}|${JSON.stringify(query)}`, async (signal) => {
    if (isBin) {
      const result = await ccApi.assignableBins(plan.cycle_count_id, query, signal);
      return {
        rows: result.data.map((bin) => ({ id: bin.bin_id, title: bin.bin_code, detail: `${bin.zone_name} › ${bin.rack_name}`, lines: bin.line_count })),
        total: result.pagination.total,
        totalPages: result.pagination.totalPages,
      };
    }
    const result = await ccApi.assignableItems(plan.cycle_count_id, query, signal);
    return {
      rows: result.data.map((item) => ({
        id: item.item_id,
        title: `${item.item_code} - ${item.item_name}`,
        detail: [item.category, item.uom].filter(Boolean).join(" · ") || "-",
        lines: item.line_count,
      })),
      total: result.pagination.total,
      totalPages: result.pagination.totalPages,
    };
  });

  const shown = targets.data || targets.lastData;
  const rows = shown?.rows || [];
  const totalPages = Math.max(shown?.totalPages || 1, 1);
  const picked = new Set(selection.ids);
  const pageIds = rows.map((row) => row.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.has(id));
  const unit = isBin ? "bins" : "items";

  const toggle = (id: string) =>
    onChange({ ...selection, ids: picked.has(id) ? selection.ids.filter((value) => value !== id) : [...selection.ids, id] });

  const togglePage = () =>
    onChange({
      ...selection,
      ids: allOnPage ? selection.ids.filter((id) => !pageIds.includes(id)) : [...new Set([...selection.ids, ...pageIds])],
    });

  const changeArea = (zoneId: string, rackId: string) => {
    setPage(1);
    onChange({ ids: [], zoneId, rackId });
  };

  return (
    <div className={subCardCls}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-gray-800 dark:text-white">{isBin ? "Pick Bins" : "Pick Items"}</h4>
          <p className={helperCls}>
            {isBin ? "Tick bins, or choose only a zone / rack to give all of its unassigned bins." : "Tick the items for this counter."} Only work that is not assigned yet is listed.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full bg-blue-light-50 px-2.5 py-1 text-xs font-semibold tabular-nums text-blue-light-700 ring-1 ring-inset ring-blue-light-500/15 dark:bg-blue-light-500/15 dark:text-blue-light-300">
          {selection.ids.length} picked
        </span>
      </div>

      <div className={cx("mt-3 grid grid-cols-1 gap-3", isBin && "sm:grid-cols-3")}>
        {isBin && (
          <>
            <div>
              <label className={labelCls} htmlFor="ccp-pick-zone">Zone</label>
              <div className="relative">
                <LayoutGrid size={14} className={fieldIconCls} aria-hidden="true" />
                <select id="ccp-pick-zone" className={cx(inputCls, "pl-8")} value={selection.zoneId} onChange={(event) => changeArea(event.target.value, "")}>
                  <option value="">{zones.loading ? "Loading zones..." : "All zones"}</option>
                  {zones.data?.map((zone) => (
                    <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="ccp-pick-rack">Rack</label>
              <div className="relative">
                <Rows3 size={14} className={fieldIconCls} aria-hidden="true" />
                <select
                  id="ccp-pick-rack"
                  className={cx(inputCls, "pl-8")}
                  value={selection.rackId}
                  disabled={!selection.zoneId}
                  onChange={(event) => changeArea(selection.zoneId, event.target.value)}
                >
                  <option value="">All racks in zone</option>
                  {racks.data?.map((rack) => (
                    <option key={rack.rack_id} value={rack.rack_id}>
                      {rack.aisle_name ? `${rack.aisle_name} / ` : ""}
                      {rack.rack_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
        <div>
          <label className={labelCls} htmlFor="ccp-pick-search">{isBin ? "Bin" : "Item"}</label>
          <div className="relative">
            <Search size={14} className={fieldIconCls} aria-hidden="true" />
            <input
              id="ccp-pick-search"
              className={cx(inputCls, "pl-8")}
              placeholder={isBin ? "Search bin code" : "Search item code or name"}
              maxLength={100}
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
          </div>
        </div>
      </div>

      {(zones.error || racks.error || targets.error) && (
        <div className="mt-3">
          <ErrorBanner message={zones.error || racks.error || targets.error || ""} onRetry={targets.error ? targets.reload : undefined} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className={helperCls}>
          {shown ? `${shown.total} unassigned ${unit}` : `Loading ${unit}...`}
          {isBin && !selection.ids.length && selection.zoneId ? ` · Save gives all of them in this ${selection.rackId ? "rack" : "zone"}.` : ""}
        </span>
        <div className="flex gap-1">
          <button type="button" className={btnGhost} onClick={togglePage} disabled={!pageIds.length}>
            {allOnPage ? "Untick this page" : "Tick this page"}
          </button>
          <button type="button" className={btnGhost} onClick={() => onChange({ ...selection, ids: [] })} disabled={!selection.ids.length}>
            Clear
          </button>
        </div>
      </div>

      <div className="custom-scrollbar mt-2 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-gray-200 bg-white/70 dark:border-gray-800 dark:bg-white/2">
        {targets.loading && !rows.length && <p className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">Loading...</p>}
        {!targets.loading && !targets.error && rows.length === 0 && (
          <p className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">No unassigned {unit} match.</p>
        )}
        {rows.map((row) => {
          const checked = picked.has(row.id);
          return (
            <label
              key={row.id}
              className={cx(
                "flex cursor-pointer items-center gap-3 border-b border-gray-100 px-3 py-2.5 text-sm transition-colors last:border-b-0 dark:border-gray-800",
                checked ? "bg-blue-light-25 dark:bg-blue-light-500/10" : "hover:bg-gray-50 dark:hover:bg-white/3",
                targets.loading && "opacity-60"
              )}
            >
              <input type="checkbox" className="size-4 shrink-0 cursor-pointer accent-blue-light-500" checked={checked} onChange={() => toggle(row.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-gray-800 dark:text-white/90">{row.title}</span>
                <span className={cx(helperCls, "block truncate")}>{row.detail}</span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-gray-500 dark:text-gray-400">
                {row.lines ? `${row.lines} line(s)` : isBin ? "Empty bin" : "No lines"}
              </span>
            </label>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm dark:text-gray-200">
          <button type="button" className={pagerBtnCls} disabled={page <= 1 || targets.loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Previous
          </button>
          <span>
            Page {Math.min(page, totalPages)} of {totalPages}
          </span>
          <button type="button" className={pagerBtnCls} disabled={page >= totalPages || targets.loading} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      )}

      {error && <p className={errorTextCls}>{error}</p>}
    </div>
  );
}
