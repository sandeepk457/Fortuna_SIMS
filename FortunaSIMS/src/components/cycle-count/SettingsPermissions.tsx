"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { ccApi, errorMessage } from "@/lib/cycleCountApi";
import type { CcPermissionGrant, CcPermissionMatrix } from "@/types/cycleCount";
import { ErrorBanner, NoticeBanner } from "./PageState";
import { btnBlue, btnOutline, cx, helperCls, switchCls, tableWrapCls, thSmCls, trCls } from "./ui";
import { useCcQuery } from "./useCcData";

type Saved = { matrix: CcPermissionMatrix; message: string; version: number };

const keyOf = (grant: CcPermissionGrant) => `${grant.role}|${grant.permission}`;
const toKeys = (grants: CcPermissionGrant[]) => new Set(grants.map(keyOf));

function PermissionGrid({ matrix, onSaved }: { matrix: CcPermissionMatrix; onSaved: (matrix: CcPermissionMatrix, message: string) => void }) {
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => toKeys(matrix.grants));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = toKeys(matrix.grants);
  const locked = toKeys(matrix.locked);
  const dirty = checked.size !== saved.size || [...checked].some((key) => !saved.has(key));
  const labelOf = (permission: string) => matrix.permissions.find((item) => item.key === permission)?.label || permission;

  const toggle = (key: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const grants = matrix.roles.flatMap((role) =>
        matrix.permissions
          .filter((permission) => {
            const key = keyOf({ role, permission: permission.key });
            return checked.has(key) || locked.has(key);
          })
          .map((permission) => ({ role, permission: permission.key }))
      );
      const result = await ccApi.savePermissions(grants);
      onSaved(result.data, result.message || "Permissions saved.");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className={tableWrapCls}>
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-white/5">
            <tr>
              <th className={cx(thSmCls, "px-3 text-gray-600 dark:text-gray-300")}>Role</th>
              {matrix.permissions.map((permission) => (
                <th key={permission.key} className={cx(thSmCls, "px-3 text-center! text-gray-600 dark:text-gray-300")}>
                  {permission.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-gray-700 dark:text-gray-200">
            {matrix.roles.map((role) => (
              <tr key={role} className={trCls}>
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold">{role}</td>
                {matrix.permissions.map((permission) => {
                  const key = keyOf({ role, permission: permission.key });
                  const fixed = locked.has(key);
                  return (
                    <td key={key} className="px-3 py-2.5 text-center">
                      <span className="inline-flex items-center gap-1.5" title={fixed ? "Always on" : undefined}>
                        <input
                          type="checkbox"
                          className={switchCls}
                          aria-label={`${role}: ${permission.label}`}
                          checked={fixed || checked.has(key)}
                          disabled={fixed || busy}
                          onChange={() => toggle(key)}
                        />
                        {fixed && <Lock size={13} className="shrink-0 text-gray-400" aria-hidden="true" />}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {matrix.locked.length > 0 && (
        <p className={helperCls}>
          Always on: {matrix.locked.map((grant) => `${grant.role} · ${labelOf(grant.permission)}`).join(", ")}.
        </p>
      )}
      {error && <ErrorBanner message={error} />}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnOutline} onClick={() => setChecked(saved)} disabled={!dirty || busy}>
          Undo changes
        </button>
        <button type="button" className={btnBlue} onClick={() => void save()} disabled={!dirty || busy}>
          {busy ? "Saving..." : "Save permissions"}
        </button>
      </div>
    </div>
  );
}

export default function SettingsPermissions() {
  const query = useCcQuery("cc-permissions", (signal) => ccApi.permissions(signal).then((res) => res.data));
  const [saved, setSaved] = useState<Saved | null>(null);
  const matrix = saved?.matrix || query.data;

  return (
    <div className="space-y-4">
      {saved && <NoticeBanner message={saved.message} />}
      {query.error && <ErrorBanner message={query.error} onRetry={query.reload} />}
      {!matrix && !query.error && <div className="h-40 animate-pulse rounded-xl bg-gray-100 dark:bg-white/5" />}
      {matrix && (
        <PermissionGrid
          key={saved?.version ?? 0}
          matrix={matrix}
          onSaved={(next, message) => setSaved((current) => ({ matrix: next, message, version: (current?.version || 0) + 1 }))}
        />
      )}
    </div>
  );
}
