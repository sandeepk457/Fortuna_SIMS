"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Save, Send } from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import type { CcBase } from "@/components/cycle-count/useCcData";
import {
  btnBlue,
  btnOutline,
  btnRed,
  cardCls,
  countTypeLabel,
  cx,
  errorTextCls,
  formatDate,
  formatMoney,
  helperCls,
  inputCls,
  labelCls,
  todayISO,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPlanDetail, CcPlanInput, CcSettings } from "@/types/cycleCount";
import ScopeBuilder, { describeScope, scopeKey, type ScopeLine } from "./ScopeBuilder";

const TABS = [
  { key: "header", label: "Header" },
  { key: "scope", label: "Scope" },
  { key: "rules", label: "Rules" },
  { key: "review", label: "Review & Submit" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

type FormState = {
  count_type: string;
  warehouse_id: string;
  plan_date: string;
  frequency: string;
  count_mode: string;
  remarks: string;
  include_blocked_stock: boolean;
  include_expired_stock: boolean;
  tolerance_percent: string;
  high_value_threshold: string;
  recount_enabled: boolean;
  max_recount_rounds: string;
};

type Errors = Partial<Record<keyof FormState | "scope", string>>;

const FIELD_TAB: Record<keyof Errors, TabKey> = {
  count_type: "header",
  warehouse_id: "header",
  plan_date: "header",
  frequency: "header",
  count_mode: "header",
  remarks: "header",
  include_blocked_stock: "scope",
  include_expired_stock: "scope",
  scope: "scope",
  tolerance_percent: "rules",
  high_value_threshold: "rules",
  recount_enabled: "rules",
  max_recount_rounds: "rules",
};

const MAX_REMARKS = 1000;

const fromSettings = (settings: CcSettings) => ({
  count_mode: settings.default_count_mode,
  tolerance_percent: String(settings.tolerance_percent),
  high_value_threshold: String(settings.high_value_threshold),
  max_recount_rounds: String(settings.max_recount_rounds),
  recount_enabled: settings.max_recount_rounds > 0,
});

export const formFromPlan = (plan: CcPlanDetail): { form: FormState; lines: ScopeLine[] } => ({
  form: {
    count_type: plan.count_type,
    warehouse_id: plan.warehouse_id,
    plan_date: plan.plan_date,
    frequency: plan.frequency || "",
    count_mode: plan.count_mode,
    remarks: plan.remarks || "",
    include_blocked_stock: plan.include_blocked_stock,
    include_expired_stock: plan.include_expired_stock,
    tolerance_percent: String(plan.tolerance_percent),
    high_value_threshold: String(plan.high_value_threshold),
    recount_enabled: plan.recount_enabled,
    max_recount_rounds: String(plan.max_recount_rounds),
  },
  lines: plan.scope
    .filter((row) => row.scope_type !== "WAREHOUSE")
    .map((row) => {
      const line = {
        scope_type: row.scope_type as ScopeLine["scope_type"],
        zone_id: row.zone_id,
        zone_name: row.zone_name,
        rack_id: row.rack_id,
        rack_name: row.rack_name,
        bin_id: row.bin_id,
        bin_code: row.bin_code,
        item_id: row.item_id,
        item_code: row.item_code,
        item_name: row.item_name,
        category: row.category,
      };
      return { ...line, key: scopeKey(line) };
    }),
});

export const newForm = (base: CcBase, settings: CcSettings): FormState => ({
  count_type: base.options.countTypes[0] || "",
  warehouse_id: "",
  plan_date: todayISO(),
  frequency: "",
  remarks: "",
  include_blocked_stock: false,
  include_expired_stock: true,
  ...fromSettings(settings),
});

const validate = (form: FormState, lines: ScopeLine[], base: CcBase, isCreate: boolean): Errors => {
  const errors: Errors = {};
  const tolerance = Number(form.tolerance_percent);
  const highValue = Number(form.high_value_threshold);
  const rounds = Number(form.max_recount_rounds);
  if (!base.options.countTypes.includes(form.count_type)) errors.count_type = "Choose the plan type.";
  if (!form.warehouse_id) errors.warehouse_id = "Choose an active warehouse.";
  if (!form.plan_date) errors.plan_date = "Choose the plan date.";
  else if (form.plan_date < todayISO()) errors.plan_date = isCreate ? "Plan date cannot be in the past." : "Plan date is in the past. Choose today or later.";
  if (form.frequency && form.count_type !== "Cycle") errors.frequency = "Frequency is for Cycle Count plans only.";
  if (!base.options.countModes.includes(form.count_mode)) errors.count_mode = "Choose the count mode.";
  if (form.remarks.length > MAX_REMARKS) errors.remarks = `Keep remarks under ${MAX_REMARKS} characters.`;
  if (form.tolerance_percent === "" || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 100) errors.tolerance_percent = "Enter 0 to 100.";
  if (form.high_value_threshold === "" || !Number.isFinite(highValue) || highValue < 0) errors.high_value_threshold = "Enter 0 or more.";
  if (form.recount_enabled && (form.max_recount_rounds === "" || !Number.isInteger(rounds) || rounds < 1 || rounds > 2)) {
    errors.max_recount_rounds = "Enter 1 or 2 rounds.";
  }
  if (form.count_type === "Cycle" && lines.length === 0) errors.scope = "Add at least one scope line.";
  return errors;
};

type Props = {
  base: CcBase;
  planId: string | null;
  planNumber: string | null;
  planStatus: string;
  initialForm: FormState;
  initialLines: ScopeLine[];
};

export default function PlanForm({ base, planId, planNumber, planStatus, initialForm, initialLines }: Props) {
  const router = useRouter();
  const { options, warehouses } = base;
  const [form, setForm] = useState<FormState>(initialForm);
  const [lines, setLines] = useState<ScopeLine[]>(initialLines);
  const [tab, setTab] = useState<TabKey>("header");
  const [submitted, setSubmitted] = useState(false);
  const [rulesTouched, setRulesTouched] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(planId);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);

  const isCreate = !savedId;
  const errors = useMemo(() => validate(form, lines, base, !planId), [form, lines, base, planId]);
  const errorCount = Object.keys(errors).length;
  const tabErrors = (key: TabKey) => (submitted ? Object.keys(errors).filter((field) => FIELD_TAB[field as keyof Errors] === key).length : 0);
  const show = (field: keyof Errors) => (submitted ? errors[field] : undefined);
  const warehouse = warehouses.find((w) => w.warehouse_id === form.warehouse_id);
  const isPhysical = form.count_type === "Physical";

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));
  const setRule = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setRulesTouched(true);
    set(key, value);
  };

  const changeWarehouse = async (warehouseId: string) => {
    set("warehouse_id", warehouseId);
    const binLines = lines.filter((line) => line.scope_type === "BIN").length;
    if (binLines) {
      setLines((current) => current.filter((line) => line.scope_type !== "BIN"));
      setInfo(`${binLines} bin scope line(s) were removed because the warehouse changed.`);
    }
    if (!warehouseId || rulesTouched) return;
    try {
      const result = await ccApi.settings(warehouseId);
      setForm((current) => (current.warehouse_id === warehouseId ? { ...current, ...fromSettings(result.data) } : current));
    } catch {
      return;
    }
  };

  const changeType = (type: string) => {
    setForm((current) => ({ ...current, count_type: type, frequency: type === "Cycle" ? current.frequency : "" }));
  };

  const payload = (): CcPlanInput => ({
    count_type: form.count_type,
    warehouse_id: form.warehouse_id,
    plan_date: form.plan_date,
    frequency: form.frequency || null,
    count_mode: form.count_mode,
    include_blocked_stock: form.include_blocked_stock,
    include_expired_stock: form.include_expired_stock,
    tolerance_percent: Number(form.tolerance_percent),
    high_value_threshold: Number(form.high_value_threshold),
    recount_enabled: form.recount_enabled,
    max_recount_rounds: form.recount_enabled ? Number(form.max_recount_rounds) : 0,
    remarks: form.remarks.trim(),
    scope: isPhysical
      ? []
      : lines.map(({ scope_type, zone_id, rack_id, bin_id, item_id, category }) => ({ scope_type, zone_id, rack_id, bin_id, item_id, category })),
  });

  const firstErrorTab = () => TABS.find((t) => Object.keys(errors).some((field) => FIELD_TAB[field as keyof Errors] === t.key))?.key;

  const startSave = (release: boolean) => {
    setSubmitted(true);
    setSaveError(null);
    if (errorCount) {
      setTab(firstErrorTab() || tab);
      return;
    }
    if (release) setConfirmRelease(true);
    else void save(false);
  };

  const save = async (release: boolean) => {
    setBusy(true);
    setSaveError(null);
    let id = savedId;
    try {
      if (id) {
        await ccApi.updatePlan(id, payload());
      } else {
        const created = await ccApi.createPlan(payload());
        id = created.data.cycle_count_id;
        setSavedId(id);
      }
    } catch (error) {
      setSaveError(errorMessage(error));
      setBusy(false);
      setConfirmRelease(false);
      return;
    }

    if (release) {
      try {
        await ccApi.releasePlan(id);
      } catch (error) {
        setSaveError(`The plan was saved as Draft, but it was not released: ${errorMessage(error)}`);
        setBusy(false);
        setConfirmRelease(false);
        return;
      }
    }
    router.push(`/NewCCPForm?mode=view&id=${id}&notice=${release ? "released" : planId ? "updated" : "created"}`);
  };

  const tabButton = (key: TabKey, label: string) => {
    const count = tabErrors(key);
    return (
      <button
        key={key}
        type="button"
        onClick={() => setTab(key)}
        className={cx(
          "rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-95",
          tab === key
            ? "bg-brand-500 text-white shadow"
            : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-white/5"
        )}
      >
        {label}
        {count > 0 && <span className={cx("ml-2 rounded-full px-1.5 text-xs font-bold", tab === key ? "bg-white text-red-600" : "bg-red-100 text-red-600 dark:bg-red-500/20 dark:text-red-300")}>{count}</span>}
      </button>
    );
  };

  const nextButton = (to: TabKey, label: string) => (
    <div className="flex justify-end">
      <button type="button" className={btnOutline} onClick={() => setTab(to)}>
        {label} →
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className={cx(cardCls, "flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between")}>
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{planId ? `Edit Count Plan ${planNumber || ""}` : "Create Count Plan"}</h3>
          <p className={helperCls}>Header → Scope → Rules → Review. Counters are assigned after release on the CCP Assignment screen.</p>
          <div className="mt-2">
            <PlanStatusBadge status={planStatus} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/CycleCountList" className={btnOutline}>
            <ArrowLeft size={16} /> Back to list
          </Link>
          <button type="button" className={btnBlue} onClick={() => startSave(false)} disabled={busy}>
            <Save size={16} /> {busy && !confirmRelease ? "Saving..." : "Save Draft"}
          </button>
          <button type="button" className={btnRed} onClick={() => startSave(true)} disabled={busy}>
            <Send size={16} /> Save & Release
          </button>
        </div>
      </div>

      {saveError && <ErrorBanner message={saveError} />}
      {submitted && errorCount > 0 && <ErrorBanner message={`Please fix ${errorCount} field(s) marked in red. Tabs with a number need attention.`} />}
      {info && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          {info}
        </div>
      )}

      <div className={cardCls}>
        <div className="flex flex-wrap gap-2 border-b border-gray-200 p-3 dark:border-gray-800">{TABS.map((t) => tabButton(t.key, t.label))}</div>

        <div className="min-w-0 p-5 sm:p-6">
          {tab === "header" && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="cc-plan-no">Plan number</label>
                    <input id="cc-plan-no" readOnly className={cx(inputCls, "bg-gray-50 dark:bg-white/5")} value={planNumber || "Given when saved"} />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-plan-type">Plan type <span className="text-brand-500">*</span></label>
                    <select id="cc-plan-type" className={cx(inputCls, show("count_type") && "border-red-400")} value={form.count_type} disabled={!isCreate} onChange={(e) => changeType(e.target.value)}>
                      {options.countTypes.map((type) => (
                        <option key={type} value={type}>{countTypeLabel(type)}</option>
                      ))}
                    </select>
                    {show("count_type") ? <p className={errorTextCls}>{errors.count_type}</p> : !isCreate && <p className={cx(helperCls, "mt-1")}>Type is fixed after the first save.</p>}
                  </div>
                </div>
                <div>
                  <label className={labelCls} htmlFor="cc-plan-wh">Warehouse <span className="text-brand-500">*</span></label>
                  <select id="cc-plan-wh" className={cx(inputCls, show("warehouse_id") && "border-red-400")} value={form.warehouse_id} onChange={(e) => void changeWarehouse(e.target.value)}>
                    <option value="">Select active warehouse</option>
                    {warehouses.map((w) => (
                      <option key={w.warehouse_id} value={w.warehouse_id}>
                        {w.warehouse_code} - {w.warehouse_name}
                        {w.city ? ` (${w.city})` : ""}
                      </option>
                    ))}
                  </select>
                  {show("warehouse_id") && <p className={errorTextCls}>{errors.warehouse_id}</p>}
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="cc-plan-date">Plan date <span className="text-brand-500">*</span></label>
                    <input id="cc-plan-date" type="date" min={todayISO()} className={cx(inputCls, show("plan_date") && "border-red-400")} value={form.plan_date} onChange={(e) => set("plan_date", e.target.value)} />
                    {show("plan_date") ? <p className={errorTextCls}>{errors.plan_date}</p> : <p className={cx(helperCls, "mt-1")}>Today or later.</p>}
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-plan-freq">Frequency</label>
                    <select id="cc-plan-freq" className={cx(inputCls, show("frequency") && "border-red-400")} value={form.frequency} disabled={isPhysical} onChange={(e) => set("frequency", e.target.value)}>
                      <option value="">{isPhysical ? "Not used for Physical Audit" : "One-time (optional)"}</option>
                      {options.frequencies.map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                    {show("frequency") && <p className={errorTextCls}>{errors.frequency}</p>}
                  </div>
                </div>
                <div>
                  <label className={labelCls} htmlFor="cc-plan-mode">Count mode <span className="text-brand-500">*</span></label>
                  <select id="cc-plan-mode" className={cx(inputCls, show("count_mode") && "border-red-400")} value={form.count_mode} onChange={(e) => set("count_mode", e.target.value)}>
                    {options.countModes.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                  <p className={cx(helperCls, "mt-1")}>Blind: counters never see the system quantity (recommended).</p>
                </div>
                <div>
                  <label className={labelCls} htmlFor="cc-plan-remarks">Remarks</label>
                  <textarea id="cc-plan-remarks" rows={3} maxLength={MAX_REMARKS} className={cx(inputCls, show("remarks") && "border-red-400")} value={form.remarks} onChange={(e) => set("remarks", e.target.value)} placeholder="Purpose of this count (optional)" />
                  <p className={cx(helperCls, "mt-1 text-right")}>
                    {form.remarks.length}/{MAX_REMARKS}
                  </p>
                </div>
                {nextButton("scope", "Next: Scope")}
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
                  <div className="font-semibold">What you are creating</div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                    <li>Cycle Count: selected locations, items or categories, often on a schedule.</li>
                    <li>Physical Audit: the whole warehouse; scope is set automatically.</li>
                    <li>After release the scope is locked and count lines are created from current stock.</li>
                  </ul>
                </div>
                {warehouse && (
                  <div className="rounded-2xl border border-gray-200 p-4 text-sm dark:border-gray-800">
                    <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Selected warehouse</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-white">
                      {warehouse.warehouse_code} - {warehouse.warehouse_name}
                    </div>
                    {warehouse.city && <div className={helperCls}>{warehouse.city}</div>}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "scope" && (
            <div className="space-y-5">
              <div>
                <h4 className="text-base font-semibold text-gray-900 dark:text-white">Scope</h4>
                <p className={helperCls}>Choose what to count. Assignment of counters is done after release.</p>
              </div>
              {isPhysical ? (
                <div className="rounded-xl border border-blue-light-200 bg-blue-light-50 px-4 py-3 text-sm text-blue-light-800 dark:border-blue-light-500/30 dark:bg-blue-light-500/10 dark:text-blue-light-200">
                  Physical Audit counts the whole warehouse{warehouse ? ` ${warehouse.warehouse_code}` : ""}. No scope lines are needed.
                </div>
              ) : (
                <ScopeBuilder
                  warehouseId={form.warehouse_id}
                  scopeTypes={options.scopeTypes}
                  lines={lines}
                  error={show("scope")}
                  onAdd={(line) => {
                    setLines((current) => [...current, line]);
                    setInfo(null);
                  }}
                  onRemove={(key) => setLines((current) => current.filter((line) => line.key !== key))}
                />
              )}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
                  <span>
                    <span className="font-semibold text-gray-800 dark:text-white/90">Include blocked stock</span>
                    <span className={cx(helperCls, "block")}>Count stock in blocked bins too.</span>
                  </span>
                  <input type="checkbox" className="h-5 w-5 accent-blue-light-500" checked={form.include_blocked_stock} onChange={(e) => set("include_blocked_stock", e.target.checked)} />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
                  <span>
                    <span className="font-semibold text-gray-800 dark:text-white/90">Include expired stock</span>
                    <span className={cx(helperCls, "block")}>Expired batches are counted and flagged.</span>
                  </span>
                  <input type="checkbox" className="h-5 w-5 accent-blue-light-500" checked={form.include_expired_stock} onChange={(e) => set("include_expired_stock", e.target.checked)} />
                </label>
              </div>
              {nextButton("rules", "Next: Rules")}
            </div>
          )}

          {tab === "rules" && (
            <div className="space-y-5">
              <div>
                <h4 className="text-base font-semibold text-gray-900 dark:text-white">Rules</h4>
                <p className={helperCls}>Pre-filled from Cycle Count settings. Changes apply to this plan only.</p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className={labelCls} htmlFor="cc-rule-tol">Variance tolerance (%) <span className="text-brand-500">*</span></label>
                  <input id="cc-rule-tol" type="number" min={0} max={100} step="0.01" className={cx(inputCls, show("tolerance_percent") && "border-red-400")} value={form.tolerance_percent} onChange={(e) => setRule("tolerance_percent", e.target.value)} />
                  {show("tolerance_percent") ? <p className={errorTextCls}>{errors.tolerance_percent}</p> : <p className={cx(helperCls, "mt-1")}>Above this, the line needs a recount.</p>}
                </div>
                <div>
                  <label className={labelCls} htmlFor="cc-rule-high">High value threshold (₹) <span className="text-brand-500">*</span></label>
                  <input id="cc-rule-high" type="number" min={0} step="1" className={cx(inputCls, show("high_value_threshold") && "border-red-400")} value={form.high_value_threshold} onChange={(e) => setRule("high_value_threshold", e.target.value)} />
                  {show("high_value_threshold") ? <p className={errorTextCls}>{errors.high_value_threshold}</p> : <p className={cx(helperCls, "mt-1")}>Bigger variances are flagged for review.</p>}
                </div>
                <div>
                  <label className={labelCls} htmlFor="cc-rule-rounds">Max recount rounds</label>
                  <input id="cc-rule-rounds" type="number" min={1} max={2} step="1" disabled={!form.recount_enabled} className={cx(inputCls, show("max_recount_rounds") && "border-red-400")} value={form.recount_enabled ? form.max_recount_rounds : "0"} onChange={(e) => setRule("max_recount_rounds", e.target.value)} />
                  {show("max_recount_rounds") && <p className={errorTextCls}>{errors.max_recount_rounds}</p>}
                </div>
              </div>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-800">
                <span>
                  <span className="font-semibold text-gray-800 dark:text-white/90">Recount enabled</span>
                  <span className={cx(helperCls, "block")}>Lines outside tolerance go to the recount queue.</span>
                </span>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-blue-light-500"
                  checked={form.recount_enabled}
                  onChange={(e) => {
                    setRulesTouched(true);
                    setForm((current) => ({
                      ...current,
                      recount_enabled: e.target.checked,
                      max_recount_rounds: e.target.checked && Number(current.max_recount_rounds) < 1 ? "1" : current.max_recount_rounds,
                    }));
                  }}
                />
              </label>
              {nextButton("review", "Next: Review")}
            </div>
          )}

          {tab === "review" && (
            <div className="space-y-5">
              <div>
                <h4 className="text-base font-semibold text-gray-900 dark:text-white">Review & Submit</h4>
                <p className={helperCls}>Save Draft keeps the plan editable. Save & Release locks the scope and creates the count lines.</p>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {[
                  {
                    title: "Header",
                    rows: [
                      ["Plan type", countTypeLabel(form.count_type)],
                      ["Warehouse", warehouse ? `${warehouse.warehouse_code} - ${warehouse.warehouse_name}` : "-"],
                      ["Plan date", formatDate(form.plan_date)],
                      ["Frequency", isPhysical ? "Not used" : form.frequency || "One-time"],
                      ["Count mode", form.count_mode],
                    ],
                  },
                  {
                    title: "Scope",
                    rows: [
                      ["Lines", isPhysical ? "Whole warehouse" : String(lines.length)],
                      ["Blocked stock", form.include_blocked_stock ? "Included" : "Excluded"],
                      ["Expired stock", form.include_expired_stock ? "Included" : "Excluded"],
                    ],
                  },
                  {
                    title: "Rules",
                    rows: [
                      ["Tolerance", `${form.tolerance_percent || "-"} %`],
                      ["High value", formatMoney(Number(form.high_value_threshold) || 0)],
                      ["Recount", form.recount_enabled ? `Yes, up to ${form.max_recount_rounds} round(s)` : "No"],
                    ],
                  },
                ].map((block) => (
                  <div key={block.title} className="rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
                    <div className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">{block.title}</div>
                    <dl className="space-y-1.5 text-sm">
                      {block.rows.map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-3">
                          <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                          <dd className="text-right font-medium text-gray-800 dark:text-white/90">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
              {!isPhysical && lines.length > 0 && (
                <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
                  {lines.map((line) => (
                    <li key={line.key}>{describeScope(line)}</li>
                  ))}
                </ul>
              )}
              {errorCount > 0 ? (
                <ErrorBanner message={`${errorCount} item(s) still need attention: ${Object.values(errors).join(" ")}`} />
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                  Everything looks complete. Save as Draft or Save & Release.
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmRelease}
        title="Save and release this plan?"
        message="The plan is saved, then released: the scope is locked and count lines are created from current stock."
        confirmLabel="Save & Release"
        tone="red"
        busy={busy}
        error={saveError}
        onClose={() => setConfirmRelease(false)}
        onConfirm={() => void save(true)}
      />
    </div>
  );
}
