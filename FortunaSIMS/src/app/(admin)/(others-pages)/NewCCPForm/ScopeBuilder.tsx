"use client";

import React, { useEffect, useState } from "react";
import { Box, Check, CircleCheck, Info, Layers, LayoutGrid, ListChecks, Package, Plus, Rows3, Search, Tags, Trash2, TriangleAlert } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnBlue, btnOutline, cx, helperCls, inputCls, labelCls, scopeTypeLabel, subCardCls, tableWrapCls, thSmCls, trCls } from "@/components/cycle-count/ui";
import { ccApi } from "@/lib/cycleCountApi";
import type { CcItem, CcScopeInput } from "@/types/cycleCount";
import { countBadgeCls, Heading, IconChip, SCOPE_ICONS, zebraCls } from "./PlanUi";

export type ScopeLine = CcScopeInput & {
  key: string;
  zone_name?: string | null;
  rack_name?: string | null;
  bin_code?: string | null;
  item_code?: string | null;
  item_name?: string | null;
};

const typeCardCls =
  "group flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50";
const typeOnCls =
  "border-blue-light-400 bg-linear-to-b from-blue-light-50 to-white text-blue-light-800 shadow-[0_0_0_3px_rgba(0,95,153,0.14),0_8px_18px_-12px_rgba(0,95,153,0.6)]! " +
  "dark:border-blue-light-500/60 dark:from-blue-light-500/15 dark:to-transparent dark:text-blue-light-100";
const typeOffCls =
  "border-gray-200 bg-white text-gray-700 hover:border-blue-light-300 hover:bg-blue-light-25 dark:border-gray-800 dark:bg-white/2 dark:text-gray-200 dark:hover:border-blue-light-500/40 dark:hover:bg-white/5";
const fieldIconCls = "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400";

const BIN_LIST_LIMIT = 100;
const ITEM_LIST_LIMIT = 20;
const SEARCH_DELAY_MS = 300;

export const scopeKey = (line: CcScopeInput) =>
  [line.scope_type, line.zone_id || "", line.rack_id || "", line.bin_id || "", line.item_id || "", line.category || ""].join("|");

type ScopeLabelSource = {
  scope_type: string;
  zone_name?: string | null;
  rack_name?: string | null;
  bin_code?: string | null;
  item_code?: string | null;
  item_name?: string | null;
  category?: string | null;
};

export const describeScope = (line: ScopeLabelSource) => {
  if (line.scope_type === "BIN") {
    const parts = [line.zone_name ? `Zone ${line.zone_name}` : null, line.rack_name ? `Rack ${line.rack_name}` : null, line.bin_code ? `Bin ${line.bin_code}` : null];
    const text = parts.filter(Boolean).join(" › ");
    return line.bin_code ? text : `${text} (all bins)`;
  }
  if (line.scope_type === "ITEM") return `${line.item_code || ""} ${line.item_name ? `- ${line.item_name}` : ""}`.trim();
  return line.category || "";
};

function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return debounced;
}

type Props = {
  warehouseId: string;
  scopeTypes: string[];
  lines: ScopeLine[];
  error?: string;
  onAdd: (line: ScopeLine) => void;
  onRemove: (key: string) => void;
};

export default function ScopeBuilder({ warehouseId, scopeTypes, lines, error, onAdd, onRemove }: Props) {
  const [type, setType] = useState(scopeTypes[0] || "BIN");
  const [zoneId, setZoneId] = useState("");
  const [rackId, setRackId] = useState("");
  const [binId, setBinId] = useState("");
  const [binSearchText, setBinSearchText] = useState("");
  const [itemSearchText, setItemSearchText] = useState("");
  const [category, setCategory] = useState("");
  const [message, setMessage] = useState("");
  const binSearch = useDebounced(binSearchText);
  const itemSearch = useDebounced(itemSearchText);

  const zones = useCcQuery(type === "BIN" && warehouseId ? `zones|${warehouseId}` : null, (signal) => ccApi.zones(warehouseId, signal).then((r) => r.data));
  const racks = useCcQuery(type === "BIN" && zoneId ? `racks|${zoneId}` : null, (signal) => ccApi.racks(zoneId, signal).then((r) => r.data));
  const bins = useCcQuery(type === "BIN" && warehouseId && zoneId ? `bins|${warehouseId}|${zoneId}|${rackId}|${binSearch}` : null, (signal) =>
    ccApi.bins({ warehouse_id: warehouseId, zone_id: zoneId, rack_id: rackId || undefined, search: binSearch || undefined, limit: BIN_LIST_LIMIT }, signal)
  );
  const items = useCcQuery(type === "ITEM" ? `items|${itemSearch}` : null, (signal) =>
    ccApi.items({ search: itemSearch || undefined, limit: ITEM_LIST_LIMIT }, signal).then((r) => r.data)
  );
  const categories = useCcQuery(type === "CATEGORY" ? "categories" : null, (signal) => ccApi.categories(signal).then((r) => r.data));

  const existing = new Set(lines.map((line) => line.key));

  const add = (line: Omit<ScopeLine, "key">) => {
    const key = scopeKey(line);
    if (existing.has(key)) {
      setMessage("This line is already in the scope.");
      return;
    }
    setMessage("");
    onAdd({ ...line, key });
  };

  const addBin = () => {
    const zone = zones.data?.find((z) => z.zone_id === zoneId);
    const rack = racks.data?.find((r) => r.rack_id === rackId);
    const bin = bins.data?.data.find((b) => b.bin_id === binId);
    if (!zone) {
      setMessage("Choose a zone first.");
      return;
    }
    add({
      scope_type: "BIN",
      zone_id: zone.zone_id,
      zone_name: zone.zone_name,
      rack_id: rack?.rack_id || null,
      rack_name: rack?.rack_name || null,
      bin_id: bin?.bin_id || null,
      bin_code: bin?.bin_code || null,
    });
    setBinId("");
  };

  const addItem = (item: CcItem) =>
    add({ scope_type: "ITEM", item_id: item.item_id, item_code: item.item_code, item_name: item.item_name });

  const addCategory = () => {
    if (!category) {
      setMessage("Choose a category first.");
      return;
    }
    add({ scope_type: "CATEGORY", category });
    setCategory("");
  };

  const changeType = (value: string) => {
    setType(value);
    setMessage("");
  };

  return (
    <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-12">
      <div className={cx(subCardCls, "@container min-w-0 @3xl:col-span-7")}>
        <div className="grid grid-cols-1 gap-2 @md:grid-cols-3" role="radiogroup" aria-label="Scope type">
          {scopeTypes.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={type === option}
              onClick={() => changeType(option)}
              className={cx(typeCardCls, type === option ? typeOnCls : typeOffCls)}
            >
              <IconChip icon={SCOPE_ICONS[option] || Layers} tone={type === option ? "solidBlue" : "gray"} size="sm" />
              <span className="min-w-0 flex-1 truncate">{scopeTypeLabel(option)}</span>
              {type === option && <CircleCheck size={16} className="shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />}
            </button>
          ))}
        </div>

        {type === "BIN" && (
          <div className="mt-4">
            {!warehouseId ? (
              <p className={cx(helperCls, "flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-3 py-3 dark:border-gray-700")}>
                <Info size={14} className="shrink-0" aria-hidden="true" />
                Choose the warehouse on the Header tab first.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @4xl:grid-cols-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <label className={labelCls} htmlFor="cc-scope-zone">Zone <span className="text-brand-500">*</span></label>
                    {zones.data && <span className={countBadgeCls}>{zones.data.length}</span>}
                  </div>
                  <div className="relative">
                    <LayoutGrid size={14} className={fieldIconCls} aria-hidden="true" />
                    <select
                      id="cc-scope-zone"
                      className={cx(inputCls, "pl-8")}
                      value={zoneId}
                      onChange={(event) => {
                        setZoneId(event.target.value);
                        setRackId("");
                        setBinId("");
                      }}
                    >
                      <option value="">{zones.loading ? "Loading zones..." : "Select zone"}</option>
                      {zones.data?.map((zone) => (
                        <option key={zone.zone_id} value={zone.zone_id}>
                          {zone.zone_name}
                          {zone.zone_type ? ` (${zone.zone_type})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <label className={labelCls} htmlFor="cc-scope-rack">Rack</label>
                    {zoneId && racks.data && <span className={countBadgeCls}>{racks.data.length}</span>}
                  </div>
                  <div className="relative">
                    <Rows3 size={14} className={fieldIconCls} aria-hidden="true" />
                    <select
                      id="cc-scope-rack"
                      className={cx(inputCls, "pl-8")}
                      value={rackId}
                      disabled={!zoneId}
                      onChange={(event) => {
                        setRackId(event.target.value);
                        setBinId("");
                      }}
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
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <label className={labelCls} htmlFor="cc-scope-bin-search">Bin</label>
                    {zoneId && bins.data && <span className={countBadgeCls}>{bins.data.pagination.total}</span>}
                  </div>
                  <div className="relative">
                    <Search size={14} className={fieldIconCls} />
                    <input
                      id="cc-scope-bin-search"
                      className={cx(inputCls, "pl-8")}
                      placeholder="Search bin code"
                      value={binSearchText}
                      disabled={!zoneId}
                      maxLength={60}
                      onChange={(event) => setBinSearchText(event.target.value)}
                    />
                  </div>
                  <div className="relative mt-2">
                    <Box size={14} className={fieldIconCls} aria-hidden="true" />
                    <select className={cx(inputCls, "pl-8")} value={binId} disabled={!zoneId} onChange={(event) => setBinId(event.target.value)} aria-label="Bin">
                      <option value="">{bins.loading ? "Loading bins..." : rackId ? "All bins in rack" : "All bins in zone"}</option>
                      {bins.data?.data.map((bin) => (
                        <option key={bin.bin_id} value={bin.bin_id}>
                          {bin.bin_code}
                        </option>
                      ))}
                    </select>
                  </div>
                  {bins.data && bins.data.pagination.total > bins.data.data.length && (
                    <p className={cx(helperCls, "mt-1")}>
                      Showing {bins.data.data.length} of {bins.data.pagination.total}. Type to search.
                    </p>
                  )}
                </div>
                <div className="flex items-end">
                  <button type="button" className={cx(btnBlue, "w-full")} onClick={addBin} disabled={!zoneId}>
                    <Plus size={16} /> Add location
                  </button>
                </div>
              </div>
            )}
            {(zones.error || racks.error || bins.error) && (
              <div className="mt-3">
                <ErrorBanner message={zones.error || racks.error || bins.error || ""} />
              </div>
            )}
          </div>
        )}

        {type === "ITEM" && (
          <div className="mt-4">
            <div className="flex items-start justify-between gap-2">
              <label className={labelCls} htmlFor="cc-scope-item">Find item</label>
              {items.data && <span className={countBadgeCls}>{items.data.length}</span>}
            </div>
            <div className="relative">
              <Search size={14} className={fieldIconCls} />
              <input
                id="cc-scope-item"
                className={cx(inputCls, "pl-8")}
                placeholder="Item code, name or barcode"
                value={itemSearchText}
                maxLength={100}
                onChange={(event) => setItemSearchText(event.target.value)}
              />
            </div>
            {items.error && (
              <div className="mt-3">
                <ErrorBanner message={items.error} onRetry={items.reload} />
              </div>
            )}
            <div className="custom-scrollbar mt-3 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-gray-200 bg-white/70 dark:border-gray-800 dark:bg-white/2">
              {items.loading && <p className="px-4 py-3 text-sm text-gray-500">Searching...</p>}
              {items.data?.length === 0 && <p className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">No active items found.</p>}
              {items.data?.map((item) => {
                const added = existing.has(scopeKey({ scope_type: "ITEM", item_id: item.item_id }));
                return (
                  <div
                    key={item.item_id}
                    className={cx(
                      "group flex items-center justify-between gap-3 border-b border-gray-100 px-3 py-2.5 text-sm transition-colors last:border-b-0 sm:px-4 dark:border-gray-800",
                      added ? "bg-blue-light-25 dark:bg-blue-light-500/10" : "hover:bg-gray-50 dark:hover:bg-white/3"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <IconChip icon={Package} tone={added ? "blue" : "gray"} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-gray-800 dark:text-white/90">
                          {item.item_code} - {item.item_name}
                        </div>
                        <div className={cx(helperCls, "truncate")}>
                          {item.category || "No category"}
                          {item.uom ? ` · ${item.uom}` : ""}
                        </div>
                      </div>
                    </div>
                    <button type="button" className={cx(added ? btnOutline : btnBlue, "shrink-0 px-3 py-1.5")} disabled={added} onClick={() => addItem(item)}>
                      {added ? <Check size={14} /> : <Plus size={14} />}
                      {added ? "Added" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {type === "CATEGORY" && (
          <div className="mt-4 grid grid-cols-1 gap-4 @lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <div className="flex items-start justify-between gap-2">
                <label className={labelCls} htmlFor="cc-scope-category">Category</label>
                {categories.data && <span className={countBadgeCls}>{categories.data.length}</span>}
              </div>
              <div className="relative">
                <Tags size={14} className={fieldIconCls} aria-hidden="true" />
                <select id="cc-scope-category" className={cx(inputCls, "pl-8")} value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">{categories.loading ? "Loading categories..." : "Select category"}</option>
                  {categories.data?.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-end">
              <button type="button" className={cx(btnBlue, "w-full")} onClick={addCategory}>
                <Plus size={16} /> Add category
              </button>
            </div>
            {categories.error && (
              <div className="@lg:col-span-2">
                <ErrorBanner message={categories.error} onRetry={categories.reload} />
              </div>
            )}
          </div>
        )}

        {message && (
          <p className="mt-3 flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
            <TriangleAlert size={14} className="shrink-0" aria-hidden="true" />
            {message}
          </p>
        )}
      </div>

      <div className="min-w-0 @3xl:col-span-5">
        <div className="rounded-2xl border border-gray-200/80 bg-white/80 p-4 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_16px_32px_-24px_rgba(0,95,153,0.45)] backdrop-blur-sm @3xl:sticky @3xl:top-24 dark:border-gray-800 dark:bg-gray-900/60">
          <Heading
            icon={ListChecks}
            tone="brand"
            level="h5"
            title={`Scope lines (${lines.length})`}
            hint="Bin lines and item/category lines are combined: stock must match both."
          />
          <div className="mt-3 flex flex-wrap gap-1.5">
            {scopeTypes.map((option) => {
              const count = lines.filter((line) => line.scope_type === option).length;
              return (
                <span
                  key={option}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset",
                    count
                      ? "bg-blue-light-50 text-blue-light-700 ring-blue-light-500/20 dark:bg-blue-light-500/15 dark:text-blue-light-200"
                      : "bg-gray-50 text-gray-500 ring-gray-200 dark:bg-white/5 dark:text-gray-400 dark:ring-white/10"
                  )}
                >
                  {scopeTypeLabel(option)}
                  <span className="tabular-nums">{count}</span>
                </span>
              );
            })}
          </div>
          <div className={cx(tableWrapCls, "mt-3 max-h-80 overflow-y-auto")}>
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-1 bg-gray-50 dark:bg-white/5">
                <tr>
                  <th className={cx(thSmCls, "px-4 text-gray-600 dark:text-gray-300")}>Type</th>
                  <th className={cx(thSmCls, "px-4 text-gray-600 dark:text-gray-300")}>What is counted</th>
                  <th className="w-20 px-4 py-2" />
                </tr>
              </thead>
              <tbody className="text-gray-700 dark:text-gray-200">
                {lines.map((line) => (
                  <tr key={line.key} className={cx(trCls, zebraCls)}>
                    <td className="whitespace-nowrap px-4 py-2 font-semibold">
                      <span className="inline-flex items-center gap-2">
                        <IconChip icon={SCOPE_ICONS[line.scope_type] || Layers} size="sm" />
                        {scopeTypeLabel(line.scope_type)}
                      </span>
                    </td>
                    <td className="px-4 py-2">{describeScope(line)}</td>
                    <td className="px-4 py-2 text-right">
                      <button type="button" className="-my-2 inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10" onClick={() => onRemove(line.key)} aria-label={`Remove ${describeScope(line)}`}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                      <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-gray-400 dark:bg-white/5" aria-hidden="true">
                        <Layers size={18} />
                      </span>
                      No scope lines yet. Add at least one location, item or category.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {error && <p className="mt-2 text-sm font-medium text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </div>
    </div>
  );
}
