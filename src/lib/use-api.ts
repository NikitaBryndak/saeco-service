"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type ApiResult } from "@/lib/client-api";

/**
 * GET `url` whenever it changes (null = idle). `reload()` refetches. State is only set from the fetch callback,
 * and a response for a stale url is dropped, so quick selection changes never show the wrong record.
 */
export function useApi<T = Record<string, unknown>>(url: string | null): { result: ApiResult<T> | null; reload: () => void } {
    const [tick, setTick] = useState(0);
    const [state, setState] = useState<{ url: string; tick: number; result: ApiResult<T> } | null>(null);

    useEffect(() => {
        if (!url) return;
        let cancelled = false;
        api<T>(url).then((result) => {
            if (!cancelled) setState({ url, tick, result });
        });
        return () => {
            cancelled = true;
        };
    }, [url, tick]);

    const reload = useCallback(() => setTick((t) => t + 1), []);
    return { result: url && state?.url === url ? state.result : null, reload };
}
