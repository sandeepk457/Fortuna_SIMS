"use client";

import React, { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcSettings } from "@/types/cycleCount";
import { ErrorBanner } from "./PageState";
import { btnBlue, btnOutline, cx, errorTextCls, helperCls, inputCls, labelCls } from "./ui";
import { useCcQuery } from "./useCcData";

type Props = {
  open: boolean;
  countModes: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

type Draft = { tolerance: string; highValue: string; rounds: string; mode: string };

const toDraft = (settings: CcSettings): Draft => ({
  tolerance: String(settings.tolerance_percent),
  highValue: String(settings.high_value_threshold),
  rounds: String(settings.max_recount_rounds),
  mode: settings.default_count_mode,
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

function SettingsForm({ initial, countModes, onClose, onSaved }: { initial: CcSettings } & Omit<Props, "open">) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = validate(draft);
  const show = (key: keyof Draft) => touched && errors[key];

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ccApi.saveSettings({
        warehouse_id: null,
        tolerance_percent: Number(draft.tolerance),
        high_value_threshold: Number(draft.highValue),
        max_recount_rounds: Number(draft.rounds),
        default_count_mode: draft.mode,
      });
      onSaved(result.message || "Settings saved.");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="cc-set-tolerance">Variance tolerance (%)</label>
          <input id="cc-set-tolerance" type="number" min={0} max={100} step="0.01" value={draft.tolerance} onChange={set("tolerance")} className={cx(inputCls, show("tolerance") && "border-red-400")} />
          {show("tolerance") ? <p className={errorTextCls}>{errors.tolerance}</p> : <p className={cx(helperCls, "mt-1")}>Above this, a recount is required.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor="cc-set-high">High value threshold (₹)</label>
          <input id="cc-set-high" type="number" min={0} step="1" value={draft.highValue} onChange={set("highValue")} className={cx(inputCls, show("highValue") && "border-red-400")} />
          {show("highValue") ? <p className={errorTextCls}>{errors.highValue}</p> : <p className={cx(helperCls, "mt-1")}>Variance value that is flagged for review.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor="cc-set-rounds">Max recount rounds</label>
          <input id="cc-set-rounds" type="number" min={0} max={2} step="1" value={draft.rounds} onChange={set("rounds")} className={cx(inputCls, show("rounds") && "border-red-400")} />
          {show("rounds") ? <p className={errorTextCls}>{errors.rounds}</p> : <p className={cx(helperCls, "mt-1")}>0 turns recounts off.</p>}
        </div>
        <div>
          <label className={labelCls} htmlFor="cc-set-mode">Default count mode</label>
          <select id="cc-set-mode" value={draft.mode} onChange={set("mode")} className={cx(inputCls, show("mode") && "border-red-400")}>
            {countModes.map((mode) => (
              <option key={mode} value={mode}>{mode}</option>
            ))}
          </select>
          <p className={cx(helperCls, "mt-1")}>Blind hides system qty from counters.</p>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className={btnBlue} disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
      </div>
    </form>
  );
}

function SettingsBody(props: Omit<Props, "open">) {
  const settings = useCcQuery("cc-settings", (signal) => ccApi.settings(undefined, signal).then((res) => res.data));
  return (
    <div>
      <h3 className="pr-12 text-lg font-semibold text-gray-900 dark:text-white">Cycle Count settings</h3>
      <p className={cx(helperCls, "mb-5 mt-1")}>Defaults for new plans (all warehouses). Each plan keeps its own copy.</p>
      {settings.loading && <div className="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
      {settings.error && <ErrorBanner message={settings.error} onRetry={settings.reload} />}
      {settings.data && <SettingsForm initial={settings.data} {...props} />}
    </div>
  );
}

export default function SettingsDialog({ open, onClose, ...rest }: Props) {
  return (
    <Modal isOpen={open} onClose={onClose} className="mx-4 max-w-2xl p-6 sm:p-8">
      <SettingsBody onClose={onClose} {...rest} />
    </Modal>
  );
}
