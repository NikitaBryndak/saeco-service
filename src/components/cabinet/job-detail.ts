import { useEffect, useReducer } from "react";
import { api, type ApiResult } from "@/lib/client-api";
import type { Detail } from "@/components/cabinet/types";

interface JobDetailState {
    id: string;
    request: number;
    detail: Detail | null;
    error: string | null;
    benchBlocked: boolean;
}

type JobDetailEvent =
    | { type: "reload"; afterBench?: boolean }
    | { type: "loaded"; request: number; result: ApiResult<Detail> };

export const initialJobDetail = (id: string): JobDetailState => ({ id, request: 0, detail: null, error: null, benchBlocked: false });

export function jobDetail(state: JobDetailState, event: JobDetailEvent): JobDetailState {
    if (event.type === "reload") {
        return { ...state, request: state.request + 1, error: null, benchBlocked: state.benchBlocked || !!event.afterBench };
    }
    // Only a successful response to the latest GET for this job can lift the bench lock.
    if (event.request !== state.request) return state;
    const { result } = event;
    if (result.ok && result.data?.id === state.id && Array.isArray(result.data.actions)) {
        return { ...state, detail: result.data, error: null, benchBlocked: false };
    }
    const inaccessible = result.status === 401 || result.status === 403 || result.status === 404;
    return {
        ...state,
        detail: state.benchBlocked && !inaccessible ? state.detail : null,
        error: result.data?.message ?? "Не вдалося завантажити заявку.",
    };
}

export function needsBenchRefresh({ ok, status, data }: Pick<ApiResult<unknown>, "ok" | "status" | "data">): boolean {
    return ok || status === 409 || status === 404 || (status === 403 && data?.code === "not_assigned");
}

export function drawerActions(detail: Detail | null, isStaff: boolean, benchBlocked: boolean) {
    return detail?.actions.filter((name) => name !== "start_bench" || (isStaff && !benchBlocked));
}

/** Unlike the board's generic reload, a bench refresh must retain the last useful detail but gate the bench action. */
export function useJobDetail(id: string) {
    const [{ request, detail, error, benchBlocked }, dispatch] = useReducer(jobDetail, id, initialJobDetail);
    useEffect(() => {
        const controller = new AbortController();
        api<Detail>(`/api/jobs/${id}`, { signal: controller.signal }).then((result) => {
            if (!controller.signal.aborted) dispatch({ type: "loaded", request, result });
        });
        return () => controller.abort();
    }, [id, request]);

    return { detail, error, benchBlocked, reload: (afterBench = false) => dispatch({ type: "reload", afterBench }) };
}
