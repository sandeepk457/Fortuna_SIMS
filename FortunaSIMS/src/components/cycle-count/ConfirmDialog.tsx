"use client";

import React, { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { btnBlue, btnGreen, btnOutline, btnRed, cx, dialogCls, errorTextCls, helperCls, inputCls, labelCls } from "./ui";

type Tone = "blue" | "red" | "green";

export type ConfirmRemarks = {
  label: string;
  required: boolean;
  placeholder?: string;
  maxLength?: number;
};

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  tone?: Tone;
  remarks?: ConfirmRemarks;
  busy?: boolean;
  error?: string | null;
  onConfirm: (remarks: string) => void;
  onClose: () => void;
};

const TONE_BTN: Record<Tone, string> = { blue: btnBlue, red: btnRed, green: btnGreen };

function ConfirmBody({ title, message, confirmLabel, tone = "blue", remarks, busy, error, onConfirm, onClose }: Omit<ConfirmDialogProps, "open">) {
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const missing = Boolean(remarks?.required && !text.trim());

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (missing || busy) return;
    onConfirm(text.trim());
  };

  return (
    <form onSubmit={submit} noValidate>
      <h3 className="pr-12 text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
      <div className="mt-3 text-sm text-gray-600 dark:text-gray-300">{message}</div>

      {remarks && (
        <div className="mt-4">
          <label className={labelCls} htmlFor="cc-confirm-remarks">
            {remarks.label} {remarks.required && <span className="text-brand-500">*</span>}
          </label>
          <textarea
            id="cc-confirm-remarks"
            rows={3}
            autoFocus
            maxLength={remarks.maxLength || 1000}
            value={text}
            placeholder={remarks.placeholder}
            onChange={(event) => setText(event.target.value)}
            onBlur={() => setTouched(true)}
            className={cx(inputCls, touched && missing && "border-red-400")}
          />
          {touched && missing ? (
            <p className={errorTextCls}>{remarks.label} is required.</p>
          ) : (
            <p className={cx(helperCls, "mt-1")}>Saved in the plan history.</p>
          )}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className={TONE_BTN[tone]} disabled={busy}>
          {busy ? "Please wait..." : confirmLabel}
        </button>
      </div>
    </form>
  );
}

export default function ConfirmDialog({ open, onClose, busy, ...rest }: ConfirmDialogProps) {
  return (
    <Modal isOpen={open} onClose={busy ? () => undefined : onClose} className={cx(dialogCls, "max-w-lg")}>
      <ConfirmBody onClose={onClose} busy={busy} {...rest} />
    </Modal>
  );
}
