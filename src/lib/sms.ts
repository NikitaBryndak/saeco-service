/**
 * SMS transport. Provider: Kyivstar (OAuth2 client-credentials, `POST /sms`).
 * Env: KYIVSTAR_CLIENT_ID, KYIVSTAR_CLIENT_SECRET, KYIVSTAR_ALPHA_NAME (required by the gateway),
 *      KYIVSTAR_BASE_URL (optional; sandbox: https://api-gateway.kyivstar.ua/sandbox/rest/v1).
 * Without credentials, non-production runs in mock mode (callers can opt out of logging message data);
 * production throws so a misconfiguration is never silent. Credentials are read at call time.
 */

const DEFAULT_BASE_URL = "https://api-gateway.kyivstar.ua/rest/v1";

let accessToken: string | null = null;
let tokenExpiresAt = 0;

/** Test hook: forget the cached OAuth token. */
export function resetSmsState(): void {
    accessToken = null;
    tokenExpiresAt = 0;
}

function config() {
    const baseUrl = process.env.KYIVSTAR_BASE_URL || DEFAULT_BASE_URL;
    return {
        clientId: process.env.KYIVSTAR_CLIENT_ID,
        clientSecret: process.env.KYIVSTAR_CLIENT_SECRET,
        alphaName: process.env.KYIVSTAR_ALPHA_NAME || undefined,
        baseUrl,
        // The OAuth2 endpoint lives at the host root regardless of the environment prefix.
        tokenUrl: `${new URL(baseUrl).origin}/idp/oauth2/token`,
    };
}

async function fetchAccessToken(cfg: ReturnType<typeof config>): Promise<string> {
    if (accessToken && Date.now() < tokenExpiresAt) return accessToken;
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64");
    const res = await fetch(cfg.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
        body: new URLSearchParams({ grant_type: "client_credentials" }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Kyivstar token request failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const data = (await res.json()) as { access_token: string; expires_in?: number };
    accessToken = data.access_token;
    // Refresh margin so a slow request never rides an expired token.
    tokenExpiresAt = Date.now() + ((data.expires_in ?? 8 * 3600) - 300) * 1000;
    return accessToken;
}

async function kyivstarRequest(cfg: ReturnType<typeof config>, path: string, init: RequestInit): Promise<Response> {
    const send = (token: string) => fetch(`${cfg.baseUrl}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    let res = await send(await fetchAccessToken(cfg));
    // The token may have been revoked server-side — retry once with a fresh one.
    if (res.status === 401) {
        accessToken = null;
        res = await send(await fetchAccessToken(cfg));
    }
    return res;
}

export interface SmsResult {
    provider: "kyivstar" | "mock";
    messageId: string;
}

/** Sends one SMS to a canonical "+380…" number. Throws on any failure. */
export async function sendSMS(phoneNumber: string, message: string, options?: { redactLogs?: boolean }): Promise<SmsResult> {
    const cfg = config();
    if (!cfg.clientId || !cfg.clientSecret) {
        if (process.env.NODE_ENV === "production") throw new Error("Kyivstar credentials are not configured.");
        console.log(options?.redactLogs ? "[SMS mock] Delivery simulated; no SMS sent." : `[SMS mock] to ${phoneNumber}: ${message}`);
        return { provider: "mock", messageId: "mock" };
    }
    if (!cfg.alphaName) throw new Error("Kyivstar alpha name is not configured (KYIVSTAR_ALPHA_NAME).");

    // Kyivstar expects the full international number without a leading '+'.
    const to = phoneNumber.replace(/^\+/, "");
    const res = await kyivstarRequest(cfg, "/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: cfg.alphaName, to, text: message }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Kyivstar SMS request failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const data = (await res.json()) as { msgId?: string; reqId?: string };
    return { provider: "kyivstar", messageId: data.msgId ?? data.reqId ?? "kyivstar-unknown" };
}
