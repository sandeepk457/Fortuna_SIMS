"use client";

import React, { useState } from "react";
import { Pencil, Plus, Save } from "lucide-react";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcReasonCode } from "@/types/cycleCount";
import { ErrorBanner, NoticeBanner, SkeletonRows } from "./PageState";
import { btnBlue, btnOutline, cx, errorTextCls, formatDateTime, helperCls, inputCls, labelCls, linkBtn, subCardCls, switchCls, tableWrapCls, thSmCls, trCls } from "./ui";
import { useCcQuery } from "./useCcData";

type Draft = { code: string; name: string; sort: string };

const EMPTY: Draft = { code: "", name: "", sort: "0" };
const CODE_PATTERN = /^[A-Z0-9_]{2,30}$/;
const MAX_CODE = 30;
const MAX_NAME = 100;
const MAX_SORT = 9999;
const HEADS = ["Code", "Name", "Sort", "Active", "Updated", "Actions"];

const validate = (draft: Draft, editing: boolean) => {
  const errors: Partial<Record<keyof Draft, string>> = {};
  const sort = Number(draft.sort);
  if (!editing && !CODE_PATTERN.test(draft.code.trim().toUpperCase())) errors.code = "Use 2 to 30 letters, digits or _.";
  if (!draft.name.trim()) errors.name = "Enter the reason name.";
  if (draft.sort !== "" && (!Number.isInteger(sort) || sort < 0 || sort > MAX_SORT)) errors.sort = `Enter a whole number from 0 to ${MAX_SORT}.`;
  return errors;
};

export default function SettingsReasonCodes() {
  const list = useCcQuery("cc-reason-codes", (signal) => ccApi.reasonCodes(signal).then((res) => res.data));
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rows = list.data || list.lastData || [];
  const errors = validate(draft, Boolean(editing));
  const show = (key: keyof Draft) => (touched ? errors[key] : undefined);

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement>) => setDraft((current) => ({ ...current, [key]: event.target.value }));

  const clearForm = () => {
    setEditing(null);
    setDraft(EMPTY);
    setTouched(false);
  };

  const startEdit = (row: CcReasonCode) => {
    setEditing(row.reason_code);
    setDraft({ code: row.reason_code, name: row.reason_name, sort: String(row.sort_order) });
    setTouched(false);
    setError(null);
    setNotice(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const body = { reason_name: draft.name.trim(), sort_order: Number(draft.sort || 0) };
    try {
      const result = editing
        ? await ccApi.updateReasonCode(editing, body)
        : await ccApi.createReasonCode({ reason_code: draft.code.trim().toUpperCase(), ...body });
      setNotice(`Reason code ${result.data.reason_code} ${editing ? "updated" : "added"}.`);
      clearForm();
      list.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (row: CcReasonCode) => {
    setRowBusy(row.reason_code);
    setError(null);
    setNotice(null);
    try {
      await ccApi.updateReasonCode(row.reason_code, { is_active: !row.is_active });
      setNotice(`Reason code ${row.reason_code} turned ${row.is_active ? "off" : "on"}.`);
      list.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRowBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} noValidate className={subCardCls}>
        <h4 className="text-sm font-semibold text-gray-800 dark:text-white">{editing ? `Edit reason code ${editing}` : "Add reason code"}</h4>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label className={labelCls} htmlFor="cc-reason-code">Code <span className="text-brand-500">*</span></label>
            <input
              id="cc-reason-code"
              className={cx(inputCls, "uppercase", show("code") && "border-red-400")}
              value={draft.code}
              maxLength={MAX_CODE}
              disabled={Boolean(editing)}
              placeholder="e.g. DAMAGED"
              onChange={set("code")}
            />
            {show("code") ? <p className={errorTextCls}>{errors.code}</p> : <p className={cx(helperCls, "mt-1")}>{editing ? "The code cannot change." : "Letters, digits and _."}</p>}
          </div>
          <div className="sm:col-span-5">
            <label className={labelCls} htmlFor="cc-reason-name">Name <span className="text-brand-500">*</span></label>
            <input id="cc-reason-name" className={cx(inputCls, show("name") && "border-red-400")} value={draft.name} maxLength={MAX_NAME} onChange={set("name")} />
            {show("name") && <p className={errorTextCls}>{errors.name}</p>}
          </div>
          <div className="sm:col-span-3">
            <label className={labelCls} htmlFor="cc-reason-sort">Sort order</label>
            <input id="cc-reason-sort" type="number" min={0} max={MAX_SORT} step="1" className={cx(inputCls, show("sort") && "border-red-400")} value={draft.sort} onChange={set("sort")} />
            {show("sort") && <p className={errorTextCls}>{errors.sort}</p>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {editing && (
            <button type="button" className={btnOutline} onClick={clearForm} disabled={busy}>
              Cancel edit
            </button>
          )}
          <button type="submit" className={btnBlue} disabled={busy}>
            {editing ? <Save size={16} /> : <Plus size={16} />}
            {busy ? "Saving..." : editing ? "Save changes" : "Add reason code"}
          </button>
        </div>
      </form>

      {notice && <NoticeBanner message={notice} />}
      {list.error && <ErrorBanner message={list.error} onRetry={list.reload} />}
      {error && <ErrorBanner message={error} />}

      <div className={tableWrapCls}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-white/5">
            <tr>
              {HEADS.map((head) => (
                <th key={head} className={cx(thSmCls, "px-3 text-gray-600 dark:text-gray-300")}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-gray-700 dark:text-gray-200">
            {list.loading && !rows.length && <SkeletonRows rows={3} cols={HEADS.length} />}
            {rows.map((row) => (
              <tr key={row.reason_code} className={cx(trCls, !row.is_active && "text-gray-400 dark:text-gray-500")}>
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{row.reason_code}</td>
                <td className="px-3 py-2.5">{row.reason_name}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{row.sort_order}</td>
                <td className="px-3 py-2.5">
                  <input
                    type="checkbox"
                    className={switchCls}
                    aria-label={`Active: ${row.reason_code}`}
                    checked={row.is_active}
                    disabled={rowBusy === row.reason_code}
                    onChange={() => void toggleActive(row)}
                  />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                  {formatDateTime(row.updated_at)}
                  {row.updated_by_name ? ` · ${row.updated_by_name}` : ""}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <button type="button" className={cx(linkBtn, "gap-1 text-blue-light-600 dark:text-blue-light-300")} onClick={() => startEdit(row)}>
                    <Pencil size={14} /> Edit
                  </button>
                </td>
              </tr>
            ))}
            {!list.loading && !list.error && rows.length === 0 && (
              <tr>
                <td colSpan={HEADS.length} className="px-3 py-6 text-center text-gray-500 dark:text-gray-400">
                  No reason codes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className={helperCls}>Codes are never deleted; turn one off to hide it from new reconciliations.</p>
    </div>
  );
}
