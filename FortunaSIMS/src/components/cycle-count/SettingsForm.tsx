"use client";

import React, { useState } from "react";
import { errorMessage } from "@/lib/cycleCountApi";
import type { CcSettingsInput } from "@/types/cycleCount";
import { ErrorBanner } from "./PageState";
import { btnBlue, btnOutline, cx, errorTextCls, helperCls, inputCls, labelCls, switchCls, toggleRowCls } from "./ui";

type Draft = {
  tolerance: string;
  highValue: string;
  rounds: string;
  mode: string;
  frequency: string;
  includeBlocked: boolean;
  includeExpired: boolean;
  freeze: boolean;
};

type Flag = "includeBlocked" | "includeExpired" | "freeze";

const FLAGS: { key: Flag; title: string; hint: string }[] = [
  { key: "includeBlocked", title: "Include blocked stock", hint: "Count stock in blocked bins too." },
  { key: "includeExpired", title: "Include expired stock", hint: "Expired batches are counted and flagged." },
  { key: "freeze", title: "Freeze Movements During Count", hint: "Recommended ON (avoid stock changes while counting)." },
];

const toDraft = (settings: CcSettingsInput): Draft => ({
  tolerance: String(settings.tolerance_percent),
  highValue: String(settings.high_value_threshold),
  rounds: String(settings.max_recount_rounds),
  mode: settings.default_count_mode,
  frequency: settings.default_frequency || "",
  includeBlocked: settings.default_include_blocked,
  includeExpired: settings.default_include_expired,
  freeze: settings.default_freeze_movements,
});

const validate = (draft: Draft) => {
  const errors: Partial<Record<keyof Draft, string>> = {};
  const tolerance = Number(draft.tolerance);
  const highValue = Number(draft.highValue);
  const rounds = Number(draft.rounds);
  if (draft.tolerance === "" || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100) errors.tolerance = "Enter 0 to 100.";
  if (draft.highValue === "" || !Number.isFinite(highValue) || highValue < 0) errors.highValue = "Enter 0 or more.";
  if (draft.rounds === "" || !Number.isInteger(rounds) || rounds < 0 || rounds > 2) errors.rounds = "Enter 0, 1 or 2.";
  if (!draft.mode) errors.mode = "Choose a count mode.";
  return errors;
};

type Props = {
  idPrefix: string;
  initial: CcSettingsInput;
  countModes: string[];
  frequencies: string[];
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (input: CcSettingsInput) => Promise<void>;
};

export default function SettingsForm({ idPrefix, initial, countModes, frequencies, submitLabel, onCancel, onSubmit }: Props) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = validate(draft);
  const show = (key: keyof Draft) => touched && errors[key];
  const id = (name: string) => `${idPrefix}-${name}`;

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        tolerance_percent: Number(draft.tolerance),
        high_value_threshold: Number(draft.highValue),
        max_recount_rounds: Number(draft.rounds),
        default_count_mode: draft.mode,
        default_frequency: draft.frequency || null,
        default_include_blocked: draft.includeBlocked,
        default_include_expired: draft.includeExpired,
        default_freeze_movements: draft.freeze,
      });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor={id("tolerance")}>Variance tolerance (%)</label>
          <input id={id("tolerance")} type="number" min={0} max={100} step="0.01" value={draft.tolerance} onChange={set("tolerance")} className={cx(inputCls, show("tolerance") && "border-red-400")} />
          {show("tolerance") ? <p className={errorTextCls}>{errors.tolerance}</p> : <p className={cx(helperCls, "mt-1")}>Above this, a recount is required.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor={id("high")}>High value threshold (₹)</label>
          <input id={id("high")} type="number" min={0} step="1" value={draft.highValue} onChange={set("highValue")} className={cx(inputCls, show("highValue") && "border-red-400")} />
          {show("highValue") ? <p className={errorTextCls}>{errors.highValue}</p> : <p className={cx(helperCls, "mt-1")}>Variance value that is flagged for review.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor={id("rounds")}>Max recount rounds</label>
          <input id={id("rounds")} type="number" min={0} max={2} step="1" value={draft.rounds} onChange={set("rounds")} className={cx(inputCls, show("rounds") && "border-red-400")} />
          {show("rounds") ? <p className={errorTextCls}>{errors.rounds}</p> : <p className={cx(helperCls, "mt-1")}>0 turns recounts off.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor={id("mode")}>Default count mode</label>
          <select id={id("mode")} value={draft.mode} onChange={set("mode")} className={cx(inputCls, show("mode") && "border-red-400")}>
            {countModes.map((mode) => (
              <option key={mode} value={mode}>{mode}</option>
            ))}
          </select>
          <p className={cx(helperCls, "mt-1")}>Blind hides system qty from counters.</p>
        </div>
        <div>
          <label className={labelCls} htmlFor={id("frequency")}>Default frequency</label>
          <select id={id("frequency")} value={draft.frequency} onChange={set("frequency")} className={inputCls}>
            <option value="">One-time</option>
            {frequencies.map((frequency) => (
              <option key={frequency} value={frequency}>{frequency}</option>
            ))}
          </select>
          <p className={cx(helperCls, "mt-1")}>For new Cycle Count plans (information only).</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FLAGS.map((flag) => (
          <label key={flag.key} className={cx(toggleRowCls, "flex-wrap gap-x-3 gap-y-2")}>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-800 dark:text-white/90">{flag.title}</span>
              <span className={helperCls}>{flag.hint}</span>
            </span>
            <input
              type="checkbox"
              className={switchCls}
              checked={draft[flag.key]}
              onChange={(event) => setDraft((current) => ({ ...current, [flag.key]: event.target.checked }))}
            />
          </label>
        ))}
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <button type="button" className={btnOutline} onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className={btnBlue} disabled={busy}>{busy ? "Saving..." : submitLabel}</button>
      </div>
    </form>
  );
}
