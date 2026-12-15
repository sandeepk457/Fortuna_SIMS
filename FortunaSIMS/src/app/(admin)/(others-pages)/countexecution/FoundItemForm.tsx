"use client";

import React, { useEffect, useState } from "react";
import { PackagePlus } from "lucide-react";
import { useCcQuery } from "@/components/cycle-count/useCcData";
import { btnBlue, btnOutline, cx, errorTextCls, helperCls, inputCls, labelCls, subCardCls } from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcTaskDetail } from "@/types/cycleCount";

const LOOKUP_DELAY_MS = 300;
const LOOKUP_LIMIT = 20;
const QTY_PATTERN = /^\d{0,9}(\.\d{0,3})?$/;

type Props = {
  task: CcTaskDetail;
  countMethods: string[];
  onAdded: (message: string) => void;
  onCancel: () => void;
};

const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();

export default function FoundItemForm({ task, countMethods, onAdded, onCancel }: Props) {
  const isBin = task.assignment_type === "BIN";
  const [bin, setBin] = useState("");
  const [item, setItem] = useState("");
  const [qty, setQty] = useState("");
  const [method, setMethod] = useState(countMethods[0] || "");
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (setter: (value: string) => void) => (value: string) => {
    setError(null);
    setter(value);
  };

  const free = (isBin ? item : bin).trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(free), LOOKUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [free]);

  const lookup = useCcQuery<string[]>(term ? `found|${isBin ? "item" : "bin"}|${term}` : null, async (signal) =>
    isBin
      ? (await ccApi.items({ search: term, limit: LOOKUP_LIMIT }, signal)).data.map((row) => row.item_code)
      : (await ccApi.bins({ warehouse_id: task.warehouse_id, search: term, limit: LOOKUP_LIMIT }, signal)).data.map((row) => row.bin_code)
  );
  const suggestions = lookup.data || lookup.lastData || [];
  const fixed = isBin ? unique(task.targets.map((t) => t.bin_code)) : unique(task.targets.map((t) => t.item_code));

  const errors = {
    bin: bin.trim() ? "" : "Select the bin.",
    item: item.trim() ? "" : "Select the item.",
    qty: qty !== "" && Number.isFinite(Number(qty)) ? "" : "Enter the counted qty (0 or more).",
    method: method ? "" : "Select the count method.",
  };
  const show = (key: keyof typeof errors) => (submitted ? errors[key] : "");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setError(null);
    if (Object.values(errors).some(Boolean)) return;
    setSaving(true);
    try {
      const result = await ccApi.addFoundItem(task.assignment_id, {
        bin_code: bin.trim(),
        item_code: item.trim(),
        counted_qty: Number(qty),
        count_method: method,
      });
      onAdded(result.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const fixedSelect = (id: string, label: string, value: string, setValue: (v: string) => void, key: "bin" | "item") => (
    <div>
      <label className={labelCls} htmlFor={id}>
        {label} <span className="text-brand-500">*</span>
      </label>
      <select id={id} className={cx(inputCls, show(key) && "border-red-400")} value={value} onChange={(event) => edit(setValue)(event.target.value)}>
        <option value="">Select {label.toLowerCase()}</option>
        {fixed.map((code) => (
          <option key={code} value={code}>{code}</option>
        ))}
      </select>
      {show(key) ? <p className={errorTextCls}>{show(key)}</p> : <p className={cx(helperCls, "mt-1")}>Only {isBin ? "bins" : "items"} of this task.</p>}
    </div>
  );

  const freeInput = (id: string, label: string, value: string, setValue: (v: string) => void, key: "bin" | "item") => (
    <div>
      <label className={labelCls} htmlFor={id}>
        {label} <span className="text-brand-500">*</span>
      </label>
      <input
        id={id}
        list={`${id}-list`}
        className={cx(inputCls, show(key) && "border-red-400")}
        placeholder={key === "item" ? "Type item code or name" : "Type bin code"}
        value={value}
        maxLength={60}
        autoComplete="off"
        onChange={(event) => edit(setValue)(event.target.value)}
      />
      <datalist id={`${id}-list`}>
        {suggestions.map((code) => (
          <option key={code} value={code} />
        ))}
      </datalist>
      {show(key) ? <p className={errorTextCls}>{show(key)}</p> : <p className={cx(helperCls, "mt-1")}>{lookup.loading ? "Searching..." : "Pick from the suggestions."}</p>}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className={cx(subCardCls, "border-blue-light-200 dark:border-blue-light-500/30")}>
      <div className="flex items-center gap-2">
        <PackagePlus size={16} className="text-blue-light-600 dark:text-blue-light-300" />
        <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Add found item</h4>
      </div>
      <p className={cx(helperCls, "mt-1")}>Stock found in a bin of this task that is not in the count list.</p>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {isBin ? fixedSelect("ce-found-bin", "Bin", bin, setBin, "bin") : freeInput("ce-found-bin", "Bin", bin, setBin, "bin")}
        {isBin ? freeInput("ce-found-item", "Item", item, setItem, "item") : fixedSelect("ce-found-item", "Item", item, setItem, "item")}
        <div>
          <label className={labelCls} htmlFor="ce-found-qty">
            Counted Qty <span className="text-brand-500">*</span>
          </label>
          <input
            id="ce-found-qty"
            inputMode="decimal"
            className={cx(inputCls, show("qty") && "border-red-400")}
            placeholder="Enter qty"
            value={qty}
            onChange={(event) => {
              if (QTY_PATTERN.test(event.target.value)) edit(setQty)(event.target.value);
            }}
          />
          {show("qty") && <p className={errorTextCls}>{show("qty")}</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor="ce-found-method">
            Count Method <span className="text-brand-500">*</span>
          </label>
          <select id="ce-found-method" className={inputCls} value={method} onChange={(event) => setMethod(event.target.value)}>
            {countMethods.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          {show("method") && <p className={errorTextCls}>{show("method")}</p>}
        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</div>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onCancel} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className={btnBlue} disabled={saving}>
          {saving ? "Please wait..." : "Add item"}
        </button>
      </div>
    </form>
  );
}
