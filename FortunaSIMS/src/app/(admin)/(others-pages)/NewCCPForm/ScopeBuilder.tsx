"use client";

import React, { useEffect, useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnBlue, cx, helperCls, inputCls, labelCls, scopeTypeLabel } from "@/components/cycle-count/ui";
import { ccApi } from "@/lib/cycleCountApi";
import type { CcItem, CcScopeInput } from "@/types/cycleCount";

export type ScopeLine = CcScopeInput & {
  key: string;
  zone_name?: string | null;
  rack_name?: string | null;
  bin_code?: string | null;
  item_code?: string | null;
  item_name?: string | null;
};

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
  disabled?: boolean;
  error?: string;
  onAdd: (line: ScopeLine) => void;
  onRemove: (key: string) => void;
};

export default function ScopeBuilder({ warehouseId, scopeTypes, lines, disabled, error, onAdd, onRemove }: Props) {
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
    <div className="space-y-5">
      {!disabled && (
        <div className="rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Scope type">
            {scopeTypes.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={type === option}
                onClick={() => changeType(option)}
                className={cx(
                  "rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-95",
                  type === option
                    ? "bg-blue-light-500 text-white shadow"
                    : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-white/5"
                )}
              >
                {scopeTypeLabel(option)}
              </button>
            ))}
          </div>

          {type === "BIN" && (
            <div className="mt-4">
              {!warehouseId ? (
                <p className={helperCls}>Choose the warehouse on the Header tab first.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <label className={labelCls} htmlFor="cc-scope-zone">Zone <span className="text-brand-500">*</span></label>
                    <select
                      id="cc-scope-zone"
                      className={inputCls}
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
                  <div>
                    <label className={labelCls} htmlFor="cc-scope-rack">Rack</label>
                    <select
                      id="cc-scope-rack"
                      className={inputCls}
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
                  <div>
                    <label className={labelCls} htmlFor="cc-scope-bin-search">Bin</label>
                    <div className="relative">
                      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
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
                    <select className={cx(inputCls, "mt-2")} value={binId} disabled={!zoneId} onChange={(event) => setBinId(event.target.value)} aria-label="Bin">
                      <option value="">{bins.loading ? "Loading bins..." : rackId ? "All bins in rack" : "All bins in zone"}</option>
                      {bins.data?.data.map((bin) => (
                        <option key={bin.bin_id} value={bin.bin_id}>
                          {bin.bin_code}
                        </option>
                      ))}
                    </select>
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
              <label className={labelCls} htmlFor="cc-scope-item">Find item</label>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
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
              <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-800">
                {items.loading && <p className="px-4 py-3 text-sm text-gray-500">Searching...</p>}
                {items.data?.length === 0 && <p className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">No active items found.</p>}
                {items.data?.map((item) => {
                  const added = existing.has(scopeKey({ scope_type: "ITEM", item_id: item.item_id }));
                  return (
                    <div key={item.item_id} className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-2 text-sm last:border-b-0 dark:border-gray-800">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-gray-800 dark:text-white/90">
                          {item.item_code} - {item.item_name}
                        </div>
                        <div className={helperCls}>
                          {item.category || "No category"}
                          {item.uom ? ` · ${item.uom}` : ""}
                        </div>
                      </div>
                      <button type="button" className={cx(btnBlue, "px-3 py-1.5")} disabled={added} onClick={() => addItem(item)}>
                        {added ? "Added" : "Add"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {type === "CATEGORY" && (
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto]">
              <div>
                <label className={labelCls} htmlFor="cc-scope-category">Category</label>
                <select id="cc-scope-category" className={inputCls} value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">{categories.loading ? "Loading categories..." : "Select category"}</option>
                  {categories.data?.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button type="button" className={btnBlue} onClick={addCategory}>
                  <Plus size={16} /> Add category
                </button>
              </div>
              {categories.error && <ErrorBanner message={categories.error} onRetry={categories.reload} />}
            </div>
          )}

          {message && <p className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-400">{message}</p>}
        </div>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h5 className="text-sm font-semibold text-gray-800 dark:text-white">Scope lines ({lines.length})</h5>
          <span className={helperCls}>Bin lines and item/category lines are combined: stock must match both.</span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-white/5">
              <tr>
                <th className="px-4 py-2 text-left font-semibold text-gray-600 dark:text-gray-300">Type</th>
                <th className="px-4 py-2 text-left font-semibold text-gray-600 dark:text-gray-300">What is counted</th>
                {!disabled && <th className="w-20 px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="text-gray-700 dark:text-gray-200">
              {lines.map((line) => (
                <tr key={line.key} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="whitespace-nowrap px-4 py-2 font-semibold">{scopeTypeLabel(line.scope_type)}</td>
                  <td className="px-4 py-2">{describeScope(line)}</td>
                  {!disabled && (
                    <td className="px-4 py-2 text-right">
                      <button type="button" className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10" onClick={() => onRemove(line.key)} aria-label={`Remove ${describeScope(line)}`}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {lines.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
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
  );
}
