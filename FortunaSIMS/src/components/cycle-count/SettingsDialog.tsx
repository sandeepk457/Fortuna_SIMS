"use client";

import React, { useState } from "react";
import { History, ShieldCheck, SlidersHorizontal, Tags, Warehouse } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { ccApi } from "@/lib/cycleCountApi";
import { ErrorBanner } from "./PageState";
import SettingsForm from "./SettingsForm";
import SettingsHistory from "./SettingsHistory";
import SettingsPermissions from "./SettingsPermissions";
import SettingsReasonCodes from "./SettingsReasonCodes";
import SettingsWarehouses from "./SettingsWarehouses";
import { cx, dialogCls, helperCls, segIdleCls, segOnCls } from "./ui";
import { useCcQuery } from "./useCcData";

type Props = {
  open: boolean;
  countModes: string[];
  frequencies: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

const TABS = [
  { key: "general", label: "General", icon: SlidersHorizontal, hint: "Defaults for new plans (all warehouses). Each plan keeps its own copy." },
  { key: "warehouse", label: "Per warehouse", icon: Warehouse, hint: "A warehouse with its own settings uses them instead of the global defaults." },
  { key: "permissions", label: "Permissions", icon: ShieldCheck, hint: "What each role can do in Cycle Count." },
  { key: "reasons", label: "Reason codes", icon: Tags, hint: "Variance reasons used when counts are reconciled." },
  { key: "history", label: "History", icon: History, hint: "Every settings change: who, when and what." },
] as const;

type TabKey = (typeof TABS)[number]["key"];

function GeneralTab({ countModes, frequencies, onClose, onSaved }: Omit<Props, "open">) {
  const settings = useCcQuery("cc-settings", (signal) => ccApi.settings(signal).then((res) => res.data));
  return (
    <>
      {settings.loading && <div className="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
      {settings.error && <ErrorBanner message={settings.error} onRetry={settings.reload} />}
      {settings.data && (
        <SettingsForm
          idPrefix="cc-set"
          initial={settings.data}
          countModes={countModes}
          frequencies={frequencies}
          submitLabel="Save settings"
          onCancel={onClose}
          onSubmit={async (input) => {
            const result = await ccApi.saveSettings(input);
            onSaved(result.message || "Settings saved.");
          }}
        />
      )}
    </>
  );
}

function SettingsBody(props: Omit<Props, "open">) {
  const [tab, setTab] = useState<TabKey>("general");
  const active = TABS.find((item) => item.key === tab) || TABS[0];
  return (
    <div>
      <h3 className="pr-12 text-lg font-semibold text-gray-900 dark:text-white">Cycle Count settings</h3>
      <p className={cx(helperCls, "mb-4 mt-1")}>{active.hint}</p>
      <div className="mb-5 rounded-2xl border border-gray-200/80 bg-gray-50/80 p-0.5 shadow-[inset_0_1px_2px_rgba(16,24,40,0.05)] dark:border-gray-800 dark:bg-white/[0.03]">
        <div
          className="custom-scrollbar flex snap-x snap-mandatory scroll-px-3 gap-1 overflow-x-auto overscroll-x-contain px-3 py-1 [mask-image:linear-gradient(to_right,transparent,#000_12px,#000_calc(100%-12px),transparent)]"
          role="tablist"
          aria-label="Settings sections"
        >
          {TABS.map((item) => {
            const Icon = item.icon;
            const selected = item.key === tab;
            return (
              <button key={item.key} type="button" role="tab" aria-selected={selected} onClick={() => setTab(item.key)} className={cx(selected ? segOnCls : segIdleCls, "gap-1.5")}>
                <Icon size={15} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
      <div role="tabpanel" aria-label={active.label}>
        {tab === "general" && <GeneralTab {...props} />}
        {tab === "warehouse" && <SettingsWarehouses countModes={props.countModes} frequencies={props.frequencies} />}
        {tab === "permissions" && <SettingsPermissions />}
        {tab === "reasons" && <SettingsReasonCodes />}
        {tab === "history" && <SettingsHistory />}
      </div>
    </div>
  );
}

export default function SettingsDialog({ open, onClose, ...rest }: Props) {
  return (
    <Modal isOpen={open} onClose={onClose} className={cx(dialogCls, "max-w-4xl")}>
      <SettingsBody onClose={onClose} {...rest} />
    </Modal>
  );
}
