"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { ccApi, errorMessage, isAbort } from "@/lib/cycleCountApi";
import type { CcMe, CcOptions, CcWarehouse } from "@/types/cycleCount";

type Result<T> = { key: string; data: T | null; error: string | null };

export function useCcQuery<T>(key: string | null, fetcher: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<Result<T> | null>(null);
  const [nonce, setNonce] = useState(0);
  const fullKey = key === null ? null : `${key}#${nonce}`;
  const load = useEffectEvent((signal: AbortSignal) => fetcher(signal));

  useEffect(() => {
    if (fullKey === null) return undefined;
    const controller = new AbortController();
    load(controller.signal)
      .then((data) => setResult({ key: fullKey, data, error: null }))
      .catch((error) => {
        if (!isAbort(error)) setResult({ key: fullKey, data: null, error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [fullKey]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const current = result && result.key === fullKey ? result : null;

  return {
    data: current ? current.data : null,
    lastData: result ? result.data : null,
    error: current ? current.error : null,
    loading: fullKey !== null && !current,
    reload,
  };
}

export type CcBase = { me: CcMe; options: CcOptions; warehouses: CcWarehouse[] };

export function useCcBase() {
  return useCcQuery<CcBase>("cc-base", async (signal) => {
    const [me, options, warehouses] = await Promise.all([ccApi.me(signal), ccApi.options(signal), ccApi.warehouses(signal)]);
    return { me: me.data, options: options.data, warehouses: warehouses.data };
  });
}
