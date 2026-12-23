import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { proxy } from "@/proxy";

const SECRET = process.env.NEXTAUTH_SECRET!;

async function request(path: string, token?: Record<string, unknown>) {
    const headers: Record<string, string> = {};
    if (token) {
        const jwt = await encode({ token, secret: SECRET });
        headers.cookie = `next-auth.session-token=${jwt}`;
    }
    return new NextRequest(`http://localhost${path}`, { headers });
}
const loc = (res: Response) => res.headers.get("location");

describe("proxy gate for /dashboard", () => {
    it("redirects anonymous visitors to /login keeping the callback", async () => {
        const res = await proxy(await request("/dashboard/front?status=ready"));
        expect(res.status).toBe(307);
        expect(loc(res)).toBe("http://localhost/login?callbackUrl=%2Fdashboard%2Ffront%3Fstatus%3Dready");
    });

    it("rejects a forged token signed with another secret", async () => {
        const jwt = await encode({ token: { phoneNumber: "+380670000001", allowedPages: ["front-jobs"] }, secret: "some-other-secret-value-xxxxxxxxxxxx" });
        const req = new NextRequest("http://localhost/dashboard/front", { headers: { cookie: `next-auth.session-token=${jwt}` } });
        expect(loc(await proxy(req))).toContain("/login");
    });

    it("lets a granted page through", async () => {
        const res = await proxy(await request("/dashboard/front", { phoneNumber: "+380670000002", allowedPages: ["front-jobs"] }));
        expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    it("opens bank transfers for an existing admin session without the new page claim", async () => {
        const path = "/dashboard/admin/transfers";
        const admin = await proxy(await request(path, { role: "admin", allowedPages: ["books"] }));
        expect(admin.status).toBe(200);
        const accountant = await proxy(await request(path, { role: "accountant", allowedPages: ["books"] }));
        expect(accountant.headers.get("location")).toContain("/dashboard/books");
    });

    it.each([
        ["/dashboard/products", "front-jobs"],
        ["/dashboard/recommended", "resources"],
    ])("opens %s for a session signed in before the page existed", async (path, earlier) => {
        const res = await proxy(await request(path, { phoneNumber: "+380670000008", allowedPages: [earlier] }));
        expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    it("sends a role to its own home when it asks for a page it lacks", async () => {
        const res = await proxy(await request("/dashboard/front", { phoneNumber: "+380670000004", allowedPages: ["workshop-queue"] }));
        expect(loc(res)).toBe("http://localhost/dashboard/workshop");
    });

    it("does not loop when the user has no pages at all", async () => {
        const res = await proxy(await request("/dashboard/front", { phoneNumber: "+380670000009", allowedPages: [] }));
        expect(loc(res)).toBe("http://localhost/");
    });

    it("blocks adminOnly pages for non-admins", async () => {
        const res = await proxy(await request("/dashboard/admin/users", { phoneNumber: "+380670000002", allowedPages: ["front-jobs"] }));
        expect(loc(res)).toBe("http://localhost/dashboard/front");
    });

    it("treats a deactivated session as signed out", async () => {
        const res = await proxy(await request("/dashboard/front", { phoneNumber: "+380670000002", allowedPages: ["front-jobs"], disabled: true }));
        expect(loc(res)).toContain("/login");
    });

    it("lets any signed-in user open the dashboard root", async () => {
        const res = await proxy(await request("/dashboard", { phoneNumber: "+380670000006", allowedPages: ["my-orders"] }));
        expect(res.headers.get("x-middleware-next")).toBe("1");
    });
});
