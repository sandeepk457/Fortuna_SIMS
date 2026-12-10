"use client";

import { useCallback, useEffect, useState } from "react";
import { cx } from "./ui";

type ToastTone = "success" | "error" | "info";
type ToastState = { id: number; tone: ToastTone; text: string } | null;

const TONES: Record<ToastTone, string> = {
  success: "border-emerald-200 border-l-emerald-500 bg-emerald-50/95 text-emerald-800 dark:border-emerald-500/30 dark:border-l-emerald-400 dark:bg-emerald-950/95 dark:text-emerald-200",
  error: "border-red-200 border-l-red-500 bg-red-50/95 text-red-800 dark:border-red-500/30 dark:border-l-red-400 dark:bg-red-950/95 dark:text-red-200",
  info: "border-blue-light-200 border-l-blue-light-500 bg-blue-light-50/95 text-blue-light-800 dark:border-blue-light-500/30 dark:border-l-blue-light-400 dark:bg-gray-900/95 dark:text-blue-light-200",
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
    <div className="fixed bottom-4 right-4 z-99999 w-[min(calc(100vw-2rem),420px)] sm:bottom-6 sm:right-6" role="status" aria-live="polite">
      <div
        className={cx(
          "flex animate-[fortunaFadeIn_200ms_ease-out] items-start gap-3 rounded-2xl border border-l-4 px-4 py-3 text-sm shadow-[0_18px_40px_-18px_rgba(16,24,40,0.45)] backdrop-blur-md",
          TONES[toast.tone]
        )}
      >
        <span className="min-w-0 flex-1 break-words font-medium">{toast.text}</span>
        <button type="button" onClick={onClose} className="-my-1.5 inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-lg leading-none opacity-60 hover:opacity-100" aria-label="Close message">
          ×
        </button>
      </div>
    </div>
  );
}
