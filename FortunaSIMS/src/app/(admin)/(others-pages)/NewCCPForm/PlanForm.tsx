"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  CalendarDays,
  Check,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  Info,
  Layers,
  Lightbulb,
  Percent,
  RotateCcw,
  Save,
  ScanLine,
  Send,
  SlidersHorizontal,
  Snowflake,
  Trash2,
  Undo2,
  Warehouse,
} from "lucide-react";
import ConfirmDialog from "@/components/cycle-count/ConfirmDialog";
import { ErrorBanner } from "@/components/cycle-count/PageState";
import { PlanStatusBadge } from "@/components/cycle-count/StatusBadge";
import type { CcBase } from "@/components/cycle-count/useCcData";
import {
  actionsCls,
  brandBarCls,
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
  subCardCls,
  switchCls,
  todayISO,
} from "@/components/cycle-count/ui";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPlanDetail, CcPlanInput, CcSettings } from "@/types/cycleCount";
import { Heading, HeroBackdrop, IconChip, kvRowCls, SCOPE_ICONS, Section, SettingRow } from "./PlanUi";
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
  freeze_movements: boolean;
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
  freeze_movements: "rules",
  tolerance_percent: "rules",
  high_value_threshold: "rules",
  recount_enabled: "rules",
  max_recount_rounds: "rules",
};

const MAX_REMARKS = 1000;

const STEP_CIRCLE = {
  active:
    "bg-linear-to-b from-brand-500 to-brand-600 text-white ring-4 ring-brand-500/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_16px_-8px_rgba(200,16,46,0.85)] dark:ring-brand-500/25",
  done: "bg-linear-to-b from-blue-light-500 to-blue-light-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_6px_12px_-6px_rgba(0,95,153,0.8)]",
  error: "bg-red-50 text-red-600 ring-2 ring-red-300 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/40",
  idle:
    "bg-white text-gray-500 ring-1 ring-gray-200 group-hover:text-blue-light-600 group-hover:ring-blue-light-300 dark:bg-gray-900 dark:text-gray-400 dark:ring-gray-700 dark:group-hover:text-blue-light-300",
};

const fromSettings = (settings: CcSettings, countType: string) => ({
  count_mode: settings.default_count_mode,
  tolerance_percent: String(settings.tolerance_percent),
  high_value_threshold: String(settings.high_value_threshold),
  max_recount_rounds: String(settings.max_recount_rounds),
  recount_enabled: settings.max_recount_rounds > 0,
  include_blocked_stock: settings.default_include_blocked,
  include_expired_stock: settings.default_include_expired,
  freeze_movements: settings.default_freeze_movements,
  frequency: countType === "Cycle" ? settings.default_frequency || "" : "",
});

const applyDefaults = (form: FormState, settings: CcSettings, touched: ReadonlySet<string>): FormState => ({
  ...form,
  ...Object.fromEntries(Object.entries(fromSettings(settings, form.count_type)).filter(([key]) => !touched.has(key))),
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
    freeze_movements: plan.freeze_movements,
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

export const newForm = (base: CcBase, settings: CcSettings): FormState => {
  const countType = base.options.countTypes[0] || "";
  return {
    count_type: countType,
    warehouse_id: "",
    plan_date: todayISO(),
    remarks: "",
    ...fromSettings(settings, countType),
  };
};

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
  canDelete: boolean;
  initialForm: FormState;
  initialLines: ScopeLine[];
};

export default function PlanForm({ base, planId, planNumber, planStatus, canDelete, initialForm, initialLines }: Props) {
  const router = useRouter();
  const { options, warehouses } = base;
  const [form, setForm] = useState<FormState>(initialForm);
  const [lines, setLines] = useState<ScopeLine[]>(initialLines);
  const [tab, setTab] = useState<TabKey>("header");
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const [savedId, setSavedId] = useState<string | null>(planId);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isCreate = !savedId;
  const errors = useMemo(() => validate(form, lines, base, !planId), [form, lines, base, planId]);
  const errorCount = Object.keys(errors).length;
  const tabErrors = (key: TabKey) => (submitted ? Object.keys(errors).filter((field) => FIELD_TAB[field as keyof Errors] === key).length : 0);
  const show = (field: keyof Errors) => (submitted ? errors[field] : undefined);
  const warehouse = warehouses.find((w) => w.warehouse_id === form.warehouse_id);
  const isPhysical = form.count_type === "Physical";

  const markTouched = (...keys: (keyof FormState)[]) => setTouched((current) => new Set([...current, ...keys]));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    markTouched(key);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const changeWarehouse = async (warehouseId: string) => {
    set("warehouse_id", warehouseId);
    const binLines = lines.filter((line) => line.scope_type === "BIN").length;
    if (binLines) {
      setLines((current) => current.filter((line) => line.scope_type !== "BIN"));
      setInfo(`${binLines} bin scope line(s) were removed because the warehouse changed.`);
    }
    if (!warehouseId) return;
    try {
      const result = await ccApi.effectiveSettings(warehouseId);
      setForm((current) => (current.warehouse_id === warehouseId ? applyDefaults(current, result.data, touched) : current));
    } catch {
      return;
    }
  };

  const reset = () => {
    setForm(initialForm);
    setLines(initialLines);
    setTouched(new Set());
    setSubmitted(false);
    setSaveError(null);
    setInfo(null);
    setTab("header");
  };

  const removeDraft = async () => {
    if (!savedId) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await ccApi.deletePlan(savedId);
      router.push("/CycleCountList");
    } catch (error) {
      setDeleteError(errorMessage(error));
      setBusy(false);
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
    freeze_movements: form.freeze_movements,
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

  const activeIndex = TABS.findIndex((t) => t.key === tab);
  const stepValid = (key: TabKey) => !Object.keys(errors).some((field) => FIELD_TAB[field as keyof Errors] === key);

  const tabButton = (key: TabKey, label: string, index: number) => {
    const count = tabErrors(key);
    const active = tab === key;
    const done = !active && index < activeIndex && stepValid(key);
    const last = index === TABS.length - 1;
    return (
      <li key={key} className={cx("flex min-w-0 items-start md:items-center", !last && "flex-1")}>
        <button
          type="button"
          onClick={() => setTab(key)}
          aria-current={active ? "step" : undefined}
          className="group flex shrink-0 flex-col items-center gap-1.5 rounded-xl px-1.5 py-1 text-center transition-colors hover:bg-blue-light-25 hover:shadow-none! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-light-500/50 md:flex-row md:gap-2.5 md:px-2.5 md:py-1.5 md:text-left dark:hover:bg-white/5"
        >
          <span
            aria-hidden="true"
            data-step={index + 1}
            className={cx(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold motion-safe:transition motion-safe:duration-200 md:h-9 md:w-9",
              !done && "before:content-[attr(data-step)]",
              STEP_CIRCLE[active ? "active" : done ? "done" : count > 0 ? "error" : "idle"]
            )}
          >
            {done && <Check size={16} strokeWidth={3} />}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className={cx(
                "max-w-22 text-[11px] font-semibold leading-tight md:max-w-none md:whitespace-nowrap md:text-sm",
                active ? "text-brand-600 dark:text-brand-300" : done ? "text-gray-800 dark:text-white/90" : "text-gray-600 dark:text-gray-300"
              )}
            >
              {label}
            </span>
            {count > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold leading-5 text-white shadow-sm">{count}</span>}
          </span>
        </button>
        {!last && (
          <span aria-hidden="true" className="relative mx-1 mt-4.75 h-0.5 min-w-3 flex-1 overflow-hidden rounded-full bg-gray-200 md:mx-3 md:mt-0 dark:bg-white/10">
            <span
              className={cx(
                "absolute inset-y-0 left-0 rounded-full bg-linear-to-r from-blue-light-500 to-brand-500 motion-safe:transition-[width] motion-safe:duration-300",
                index < activeIndex ? "w-full" : "w-0"
              )}
            />
          </span>
        )}
      </li>
    );
  };

  const nextButton = (to: TabKey, label: string) => (
    <div className="flex justify-end border-t border-gray-100 pt-4 dark:border-gray-800">
      <button type="button" className={cx(btnOutline, "group")} onClick={() => setTab(to)}>
        {label} <span aria-hidden="true" className="motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:translate-x-0.5">→</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className={cx(cardCls, brandBarCls, "@container overflow-hidden p-4 before:z-10 sm:p-6")}>
        <HeroBackdrop />
        <div className="relative flex flex-col gap-4 @4xl:flex-row @4xl:items-center @4xl:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <IconChip icon={planId ? ClipboardPen : ClipboardList} tone="solid" size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-gray-900 sm:text-xl dark:text-white">{planId ? `Edit Count Plan ${planNumber || ""}` : "Create Count Plan"}</h3>
                <PlanStatusBadge status={planStatus} />
              </div>
              <p className={cx(helperCls, "mt-1")}>Header → Scope → Rules → Review. Counters are assigned after release on the CCP Assignment screen.</p>
            </div>
          </div>
          <div className={cx(actionsCls, "shrink-0")}>
            <Link href="/CycleCountList" className={btnOutline}>
              <ArrowLeft size={16} /> Back to list
            </Link>
            <button type="button" className={btnOutline} onClick={reset} disabled={busy}>
              <Undo2 size={16} /> Reset
            </button>
            {canDelete && (
              <button
                type="button"
                className={cx(btnOutline, "text-red-600! hover:text-red-700! dark:text-red-400! dark:hover:text-red-300!")}
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDelete(true);
                }}
                disabled={busy}
              >
                <Trash2 size={16} /> Delete draft
              </button>
            )}
            <button type="button" className={btnBlue} onClick={() => startSave(false)} disabled={busy}>
              <Save size={16} /> {busy && !confirmRelease && !confirmDelete ? "Saving..." : "Save Draft"}
            </button>
            <button type="button" className={btnRed} onClick={() => startSave(true)} disabled={busy}>
              <Send size={16} /> Save & Release
            </button>
          </div>
        </div>
      </div>

      {saveError && <ErrorBanner message={saveError} />}
      {submitted && errorCount > 0 && <ErrorBanner message={`Please fix ${errorCount} field(s) marked in red. Tabs with a number need attention.`} />}
      {info && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{info}</span>
        </div>
      )}

      <div className={cardCls}>
        <nav
          aria-label="Plan steps"
          className="custom-scrollbar overflow-x-auto overscroll-x-contain rounded-t-2xl border-b border-gray-200/80 bg-linear-to-b from-gray-50/90 to-white/30 px-3 py-3 sm:px-5 sm:py-4 dark:border-gray-800 dark:from-white/3 dark:to-transparent"
        >
          <ol className="flex min-w-max items-start md:items-center">{TABS.map((t, index) => tabButton(t.key, t.label, index))}</ol>
        </nav>

        <div className="@container min-w-0 p-4 sm:p-6">
          {tab === "header" && (
            <div className="grid grid-cols-12 gap-5 @4xl:gap-6">
              <div className="col-span-12 min-w-0 space-y-5 @3xl:col-span-8">
                <Section icon={ClipboardList} title="Plan basics">
                  <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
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
                    <div className="@lg:col-span-2">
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
                  </div>
                </Section>
                <Section icon={CalendarDays} title="Schedule">
                  <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2">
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
                </Section>
                <Section icon={ScanLine} title="Counting">
                  <div className="space-y-4">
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
                  </div>
                </Section>
                {nextButton("scope", "Next: Scope")}
              </div>

              <aside className="col-span-12 min-w-0 @3xl:col-span-4">
                <div className="space-y-4 @3xl:sticky @3xl:top-24">
                  <div className="relative overflow-hidden rounded-2xl border border-blue-light-200/80 bg-linear-to-br from-blue-light-50 via-white to-brand-25 p-4 text-sm text-gray-700 shadow-[0_1px_2px_rgba(16,24,40,0.05),0_16px_32px_-24px_rgba(0,95,153,0.5)] sm:p-5 dark:border-blue-light-500/20 dark:from-blue-light-500/10 dark:via-gray-900 dark:to-brand-500/10 dark:text-gray-300">
                    <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-blue-light-400/20 blur-2xl" />
                    <div className="relative flex items-center gap-2.5">
                      <IconChip icon={Lightbulb} />
                      <div className="font-semibold text-gray-900 dark:text-white">What you are creating</div>
                    </div>
                    <ul className="relative mt-3 space-y-2.5 text-xs leading-relaxed">
                      <li className="flex gap-2">
                        <CircleCheck size={14} className="mt-0.5 shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                        <span>Cycle Count: selected locations, items or categories, often on a schedule.</span>
                      </li>
                      <li className="flex gap-2">
                        <CircleCheck size={14} className="mt-0.5 shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                        <span>Physical Audit: the whole warehouse; scope is set automatically.</span>
                      </li>
                      <li className="flex gap-2">
                        <CircleCheck size={14} className="mt-0.5 shrink-0 text-blue-light-500 dark:text-blue-light-300" aria-hidden="true" />
                        <span>After release the scope is locked and count lines are created from current stock.</span>
                      </li>
                    </ul>
                  </div>
                  {warehouse && (
                    <div className="flex items-start gap-3 rounded-2xl border border-gray-200/80 bg-white/70 p-4 text-sm shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-gray-800 dark:bg-white/2">
                      <IconChip icon={Warehouse} tone="brand" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Selected warehouse</div>
                        <div className="mt-1 wrap-break-word font-semibold text-gray-900 dark:text-white">
                          {warehouse.warehouse_code} - {warehouse.warehouse_name}
                        </div>
                        {warehouse.city && <div className={helperCls}>{warehouse.city}</div>}
                      </div>
                    </div>
                  )}
                </div>
              </aside>
            </div>
          )}

          {tab === "scope" && (
            <div className="space-y-5">
              <Heading icon={Layers} tone="brand" title="Scope" hint="Choose what to count. Assignment of counters is done after release." />
              {isPhysical ? (
                <div className="flex items-start gap-3 rounded-xl border border-blue-light-200 bg-linear-to-r from-blue-light-50 to-white px-4 py-3 text-sm text-blue-light-800 dark:border-blue-light-500/30 dark:from-blue-light-500/10 dark:to-transparent dark:text-blue-light-200">
                  <IconChip icon={Warehouse} size="sm" />
                  <span className="min-w-0 self-center">
                    Physical Audit counts the whole warehouse{warehouse ? ` ${warehouse.warehouse_code}` : ""}. No scope lines are needed.
                  </span>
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
              <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
                <SettingRow icon={Ban} tone="gray" title="Include blocked stock" hint="Count stock in blocked bins too.">
                  <input type="checkbox" className={switchCls} checked={form.include_blocked_stock} onChange={(e) => set("include_blocked_stock", e.target.checked)} />
                </SettingRow>
                <SettingRow icon={CalendarClock} tone="amber" title="Include expired stock" hint="Expired batches are counted and flagged.">
                  <input type="checkbox" className={switchCls} checked={form.include_expired_stock} onChange={(e) => set("include_expired_stock", e.target.checked)} />
                </SettingRow>
              </div>
              {nextButton("rules", "Next: Rules")}
            </div>
          )}

          {tab === "rules" && (
            <div className="space-y-5">
              <Heading icon={SlidersHorizontal} tone="brand" title="Rules" hint="Pre-filled from Cycle Count settings. Changes apply to this plan only." />
              <SettingRow icon={Snowflake} title="Freeze Movements During Count" hint="Recommended ON (avoid stock changes while counting).">
                <input type="checkbox" className={switchCls} checked={form.freeze_movements} onChange={(e) => set("freeze_movements", e.target.checked)} />
              </SettingRow>
              <Section icon={Percent} title="Variance & recount">
                <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @3xl:grid-cols-3">
                  <div>
                    <label className={labelCls} htmlFor="cc-rule-tol">Variance tolerance (%) <span className="text-brand-500">*</span></label>
                    <input id="cc-rule-tol" type="number" min={0} max={100} step="0.01" className={cx(inputCls, show("tolerance_percent") && "border-red-400")} value={form.tolerance_percent} onChange={(e) => set("tolerance_percent", e.target.value)} />
                    {show("tolerance_percent") ? <p className={errorTextCls}>{errors.tolerance_percent}</p> : <p className={cx(helperCls, "mt-1")}>Above this, the line needs a recount.</p>}
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-rule-high">High value threshold (₹) <span className="text-brand-500">*</span></label>
                    <input id="cc-rule-high" type="number" min={0} step="1" className={cx(inputCls, show("high_value_threshold") && "border-red-400")} value={form.high_value_threshold} onChange={(e) => set("high_value_threshold", e.target.value)} />
                    {show("high_value_threshold") ? <p className={errorTextCls}>{errors.high_value_threshold}</p> : <p className={cx(helperCls, "mt-1")}>Bigger variances are flagged for review.</p>}
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="cc-rule-rounds">Max recount rounds</label>
                    <input id="cc-rule-rounds" type="number" min={1} max={2} step="1" disabled={!form.recount_enabled} className={cx(inputCls, show("max_recount_rounds") && "border-red-400")} value={form.recount_enabled ? form.max_recount_rounds : "0"} onChange={(e) => set("max_recount_rounds", e.target.value)} />
                    {show("max_recount_rounds") && <p className={errorTextCls}>{errors.max_recount_rounds}</p>}
                  </div>
                </div>
                <div className="mt-4">
                  <SettingRow icon={RotateCcw} tone="amber" title="Recount enabled" hint="Lines outside tolerance go to the recount queue.">
                    <input
                      type="checkbox"
                      className={switchCls}
                      checked={form.recount_enabled}
                      onChange={(e) => {
                        markTouched("recount_enabled", "max_recount_rounds");
                        setForm((current) => ({
                          ...current,
                          recount_enabled: e.target.checked,
                          max_recount_rounds: e.target.checked && Number(current.max_recount_rounds) < 1 ? "1" : current.max_recount_rounds,
                        }));
                      }}
                    />
                  </SettingRow>
                </div>
              </Section>
              {nextButton("review", "Next: Review")}
            </div>
          )}

          {tab === "review" && (
            <div className="space-y-5">
              <Heading icon={ClipboardCheck} tone="brand" title="Review & Submit" hint="Save Draft keeps the plan editable. Save & Release locks the scope and creates the count lines." />
              <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
                {[
                  {
                    title: "Header",
                    icon: ClipboardList,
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
                    icon: Layers,
                    rows: [
                      ["Lines", isPhysical ? "Whole warehouse" : String(lines.length)],
                      ["Blocked stock", form.include_blocked_stock ? "Included" : "Excluded"],
                      ["Expired stock", form.include_expired_stock ? "Included" : "Excluded"],
                    ],
                  },
                  {
                    title: "Rules",
                    icon: SlidersHorizontal,
                    rows: [
                      ["Freeze Movements", form.freeze_movements ? "Yes" : "No"],
                      ["Tolerance", `${form.tolerance_percent || "-"} %`],
                      ["High value", formatMoney(Number(form.high_value_threshold) || 0)],
                      ["Recount", form.recount_enabled ? `Yes, up to ${form.max_recount_rounds} round(s)` : "No"],
                    ],
                  },
                ].map((block) => (
                  <div key={block.title} className={cx(subCardCls, "group transition-colors hover:border-blue-light-200 dark:hover:border-blue-light-500/30")}>
                    <div className="mb-3 flex items-center gap-2.5 border-b border-gray-100 pb-3 dark:border-gray-800">
                      <IconChip icon={block.icon} size="sm" />
                      <div className="text-sm font-semibold text-gray-900 dark:text-white">{block.title}</div>
                    </div>
                    <dl className="space-y-0.5 text-sm">
                      {block.rows.map(([k, v]) => (
                        <div key={k} className={kvRowCls}>
                          <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                          <dd className="min-w-0 wrap-break-word text-right font-medium text-gray-800 dark:text-white/90">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
              {!isPhysical && lines.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {lines.map((line) => (
                    <li
                      key={line.key}
                      className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-blue-light-200/80 bg-white/80 py-1 pl-1 pr-3 text-sm text-gray-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-blue-light-500/25 dark:bg-white/3 dark:text-gray-200"
                    >
                      <IconChip icon={SCOPE_ICONS[line.scope_type] || Layers} size="sm" />
                      <span className="min-w-0 wrap-break-word">{describeScope(line)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {errorCount > 0 ? (
                <ErrorBanner message={`${errorCount} item(s) still need attention: ${Object.values(errors).join(" ")}`} />
              ) : (
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-linear-to-r from-emerald-50 to-white px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:from-emerald-500/10 dark:to-transparent dark:text-emerald-300">
                  <CircleCheck size={18} className="mt-px shrink-0" aria-hidden="true" />
                  <span className="min-w-0">Everything looks complete. Save as Draft or Save & Release.</span>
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
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete draft ${planNumber || ""}?`}
        message="The draft and its scope are removed. Its history entry is kept."
        confirmLabel="Delete draft"
        tone="red"
        busy={busy}
        error={deleteError}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void removeDraft()}
      />
    </div>
  );
}
