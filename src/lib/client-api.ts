/** Tiny fetch wrapper for the browser: JSON in, `{ ok, status, data }` out. Never throws on HTTP errors. */
export interface ApiResult<T> {
    ok: boolean;
    status: number;
    data: T & { message?: string; code?: string; field?: string };
}

export async function api<T = Record<string, unknown>>(url: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<ApiResult<T>> {
    try {
        const res = await fetch(url, {
            method: init.method ?? "GET",
            headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            cache: "no-store",
            signal: init.signal,
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
    } catch {
        return { ok: false, status: 0, data: { message: "Немає зв'язку з сервером. Спробуйте ще раз." } as ApiResult<T>["data"] };
    }
}

export const formatDateTime = (value: string | Date | null | undefined): string =>
    value ? new Date(value).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
