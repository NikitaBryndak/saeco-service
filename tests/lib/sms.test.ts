import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { sendSMS, resetSmsState } from "@/lib/sms";

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("sendSMS", () => {
    const env = { ...process.env };
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        resetSmsState();
        fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        process.env = { ...env };
    });

    const configure = () => {
        process.env.KYIVSTAR_CLIENT_ID = "id";
        process.env.KYIVSTAR_CLIENT_SECRET = "secret";
        process.env.KYIVSTAR_ALPHA_NAME = "SaecoSvc";
    };

    it("mock mode (no credentials, non-production): logs and does not call the network", async () => {
        const log = vi.spyOn(console, "log").mockImplementation(() => {});
        const result = await sendSMS("+380671112233", "hello");
        expect(result.provider).toBe("mock");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(expect.stringContaining("hello"));
    });

    it("production without credentials throws instead of silently dropping the message", async () => {
        (process.env as Record<string, string>).NODE_ENV = "production";
        await expect(sendSMS("+380671112233", "x")).rejects.toThrow(/credentials/i);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("requires an alpha name (the gateway has no default sender)", async () => {
        configure();
        delete process.env.KYIVSTAR_ALPHA_NAME;
        await expect(sendSMS("+380671112233", "x")).rejects.toThrow(/alpha name/i);
    });

    it("fetches a token with Basic auth, then posts the SMS with the number lacking '+'", async () => {
        configure();
        fetchMock.mockResolvedValueOnce(jsonRes({ access_token: "tok", expires_in: 28800 })).mockResolvedValueOnce(jsonRes({ msgId: "m-1" }));
        const result = await sendSMS("+380671112233", "Привіт");
        expect(result).toEqual({ provider: "kyivstar", messageId: "m-1" });

        const [tokenUrl, tokenInit] = fetchMock.mock.calls[0];
        expect(tokenUrl).toBe("https://api-gateway.kyivstar.ua/idp/oauth2/token");
        expect(tokenInit.headers.Authorization).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
        expect(String(tokenInit.body)).toContain("grant_type=client_credentials");

        const [smsUrl, smsInit] = fetchMock.mock.calls[1];
        expect(smsUrl).toBe("https://api-gateway.kyivstar.ua/rest/v1/sms");
        expect(smsInit.headers.Authorization).toBe("Bearer tok");
        expect(JSON.parse(smsInit.body)).toEqual({ from: "SaecoSvc", to: "380671112233", text: "Привіт" });
    });

    it("caches the token across sends", async () => {
        configure();
        fetchMock.mockResolvedValueOnce(jsonRes({ access_token: "tok", expires_in: 28800 })).mockImplementation(() => Promise.resolve(jsonRes({ msgId: "m" })));
        await sendSMS("+380671112233", "a");
        await sendSMS("+380671112233", "b");
        expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("oauth2")).length).toBe(1);
    });

    it("retries once with a fresh token when the gateway answers 401", async () => {
        configure();
        fetchMock
            .mockResolvedValueOnce(jsonRes({ access_token: "old" }))
            .mockResolvedValueOnce(new Response("", { status: 401 }))
            .mockResolvedValueOnce(jsonRes({ access_token: "new" }))
            .mockResolvedValueOnce(jsonRes({ msgId: "m-2" }));
        expect((await sendSMS("+380671112233", "x")).messageId).toBe("m-2");
        expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe("Bearer new");
    });

    it("surfaces gateway failures", async () => {
        configure();
        fetchMock.mockResolvedValueOnce(jsonRes({ access_token: "tok" })).mockResolvedValueOnce(new Response("bad sender", { status: 400 }));
        await expect(sendSMS("+380671112233", "x")).rejects.toThrow(/400.*bad sender/);
    });

    it("surfaces token failures", async () => {
        configure();
        fetchMock.mockResolvedValueOnce(new Response("nope", { status: 403 }));
        await expect(sendSMS("+380671112233", "x")).rejects.toThrow(/token request failed \(403\)/);
    });

    it("honours a sandbox base URL (token endpoint stays at the host root)", async () => {
        configure();
        process.env.KYIVSTAR_BASE_URL = "https://api-gateway.kyivstar.ua/sandbox/rest/v1";
        fetchMock.mockResolvedValueOnce(jsonRes({ access_token: "t" })).mockResolvedValueOnce(jsonRes({ reqId: "r-1" }));
        const result = await sendSMS("+380671112233", "x");
        expect(fetchMock.mock.calls[0][0]).toBe("https://api-gateway.kyivstar.ua/idp/oauth2/token");
        expect(fetchMock.mock.calls[1][0]).toBe("https://api-gateway.kyivstar.ua/sandbox/rest/v1/sms");
        expect(result.messageId).toBe("r-1");
    });
});
