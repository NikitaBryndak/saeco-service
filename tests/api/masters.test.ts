import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
import type { NextRequest } from "next/server";
import { GET as mastersGet } from "@/app/api/masters/route";
import User from "@/models/user";
import { makeCast, signInAs, jsonRequest, PHONES, makeUser } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
});
const get = async () => {
    const res = await mastersGet(jsonRequest("/api/masters", "GET") as NextRequest);
    return { status: res.status, body: await res.json() };
};

describe("GET /api/masters (the manager's picker)", () => {
    it("lists active people who can take workshop jobs, by name, with nothing else", async () => {
        await signInAs(cast.manager);
        const r = await get();
        expect(r.status).toBe(200);
        const phones = r.body.items.map((i: { phoneNumber: string }) => i.phoneNumber);
        expect(phones).toContain(PHONES.master);
        expect(phones).toContain(PHONES.master2);
        expect(phones).not.toContain(PHONES.client);
        expect(phones).not.toContain(PHONES.manager);
        for (const item of r.body.items) expect(Object.keys(item).sort()).toEqual(["name", "phoneNumber"]);
    });

    it("excludes deactivated and not-yet-activated accounts", async () => {
        await User.updateOne({ phoneNumber: PHONES.master2 }, { $set: { active: false } });
        await User.create({ name: "Новий майстер", phoneNumber: "+380679990000", role: "master" }); // pending: cannot log in yet
        await signInAs(cast.manager);
        const phones = (await get()).body.items.map((i: { phoneNumber: string }) => i.phoneNumber);
        expect(phones).not.toContain(PHONES.master2);
        expect(phones).not.toContain("+380679990000");
    });

    it("is for managers only", async () => {
        const stranger = await makeUser("+380670002222", "client");
        for (const [who, status] of [[null, 401], [stranger, 403], [cast.master, 403], [cast.manager, 200], [cast.admin, 200]] as const) {
            await signInAs(who);
            expect((await get()).status, who?.role ?? "anon").toBe(status);
        }
    });
});
