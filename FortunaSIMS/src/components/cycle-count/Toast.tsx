"use client";

import { useCallback, useEffect, useState } from "react";
import { cx } from "./ui";

type ToastTone = "success" | "error" | "info";
type ToastState = { id: number; tone: ToastTone; text: string } | null;

const TONES: Record<ToastTone, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950 dark:text-emerald-200",
  error: "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950 dark:text-red-200",
  info: "border-blue-light-200 bg-blue-light-50 text-blue-light-800 dark:border-blue-light-500/30 dark:bg-gray-900 dark:text-blue-light-200",
};

export function useToast() {
  const [toast, setToast] = useState<ToastState>(null);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), toast.tone === "error" ? 7000 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((tone: ToastTone, text: string) => setToast({ id: Date.now(), tone, text }), []);
  const clearToast = useCallback(() => setToast(null), []);

  return { toast, showToast, clearToast };
}

export function Toast({ toast, onClose }: { toast: ToastState; onClose: () => void }) {
  if (!toast) return null;
  return (
    <div className="fixed bottom-6 right-6 z-99999 w-[min(92vw,420px)]" role="status" aria-live="polite">
      <div className={cx("flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm shadow-lg", TONES[toast.tone])}>
        <span className="flex-1 font-medium">{toast.text}</span>
        <button type="button" onClick={onClose} className="text-lg leading-none opacity-60 hover:opacity-100" aria-label="Close message">
          ×
        </button>
      </div>
    </div>
  );
}
