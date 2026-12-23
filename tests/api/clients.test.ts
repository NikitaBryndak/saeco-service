import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/sms", () => ({ sendSMS: vi.fn(async () => ({ provider: "mock", messageId: "m" })), resetSmsState: vi.fn() }));
import type { NextRequest } from "next/server";
import { GET as clientsGet, POST as clientsPost } from "@/app/api/clients/route";
import { GET as jobsGet, POST as jobsPost } from "@/app/api/jobs/route";
import { POST as publicRequest } from "@/app/api/public/requests/route";
import ServiceJob from "@/models/serviceJob";
import User from "@/models/user";
import { makeCast, signInAs, jsonRequest, PHONES } from "../helpers";

let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => {
    cast = await makeCast();
    await signInAs(cast.manager);
});

const json = async (r: Response) => ({ status: r.status, body: await r.json() });
const register = async (body: unknown) => json(await clientsPost(jsonRequest("/api/clients", "POST", body) as NextRequest));
const search = async (q: string) => json(await clientsGet(jsonRequest(`/api/clients?${new URLSearchParams({ q })}`, "GET") as NextRequest));
const intake = async (clientPhone: string) => json(await jobsPost(jsonRequest("/api/jobs", "POST", { clientPhone, description: "Дзвонив щодо ремонту", source: "phone", device: {} }) as NextRequest));
const webRequest = async (firstName: string, ip: string) => json(await publicRequest(jsonRequest("/api/public/requests", "POST", { firstName, lastName: "Гриценко", phoneNumber: "0931112233", description: `Не гріє воду, пише ${firstName}` }, { "x-forwarded-for": ip }) as NextRequest));

const taras = { firstName: "Тарас", lastName: "Шевчук", phoneNumber: "068 907 00 70" };

describe("client registry", () => {
    it("registers a client once per phone and never renames the record on a repeat", async () => {
        expect(await register(taras)).toMatchObject({ status: 201, body: { name: "Тарас Шевчук", phoneNumber: "+380689070070", existing: false } });
        expect(await register({ firstName: "Інше", lastName: "Ім'я", phoneNumber: "+380689070070" })).toMatchObject({ status: 200, body: { name: "Тарас Шевчук", existing: true } });
        const records = await User.find({ phoneNumber: "+380689070070" }).lean();
        expect(records).toMatchObject([{ name: "Тарас Шевчук", role: "client", active: true }]);
        expect(records[0].password).toBeUndefined();
    });

    it("keeps one record when the same phone is registered concurrently", async () => {
        const results = await Promise.all([register(taras), register(taras), register(taras)]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
        expect(await User.countDocuments({ phoneNumber: "+380689070070" })).toBe(1);
    });

    it("requires first name, last name and a valid phone", async () => {
        for (const bad of [{ ...taras, firstName: "" }, { ...taras, lastName: " " }, { ...taras, phoneNumber: "abc" }]) {
            expect((await register(bad)).status, JSON.stringify(bad)).toBe(400);
        }
        expect(await User.countDocuments({ phoneNumber: "+380689070070" })).toBe(0);
    });

    it("finds by surname in any case and word order, or by a partly typed phone, and lists only clients", async () => {
        await register(taras);
        for (const q of ["шевчук", "Шевчук Тар", "068 907", "+38068907"]) {
            expect((await search(q)).body.items, q).toEqual([{ name: "Тарас Шевчук", phoneNumber: "+380689070070" }]);
        }
        expect((await search("Шевчук Іван")).body.items).toEqual([]);
        expect((await search("Майстер")).body.items).toEqual([]);
        expect((await search("(.*")).status).toBe(200);
    });

    it("is closed to masters, clients and anonymous callers", async () => {
        for (const [user, status] of [[cast.master, 403], [cast.client, 403], [null, 401]] as const) {
            await signInAs(user);
            expect((await search("")).status).toBe(status);
            expect((await register(taras)).status).toBe(status);
        }
    });
});

describe("every repair belongs to a client", () => {
    it("refuses intake for an unregistered phone and records it under the registry name once registered", async () => {
        expect(await intake("+380689070070")).toMatchObject({ status: 404, body: { code: "client_not_found" } });
        expect(await ServiceJob.countDocuments()).toBe(0);
        expect(await User.countDocuments({ phoneNumber: "+380689070070" })).toBe(0);

        await register(taras);
        expect((await intake("0689070070")).status).toBe(201);
        expect(await ServiceJob.findOne().lean()).toMatchObject({ clientName: "Тарас Шевчук", clientPhone: "+380689070070" });
    });

    it("registers the sender of a web request, keeping the first name on record for later ones", async () => {
        expect((await webRequest("Ольга", "90.0.0.1")).status).toBe(201);
        expect((await webRequest("Оля", "90.0.0.2")).status).toBe(201);
        expect((await search("Гриценко")).body.items).toEqual([{ name: "Ольга Гриценко", phoneNumber: "+380931112233" }]);
        expect((await ServiceJob.find().lean()).map((j) => j.clientName)).toEqual(["Ольга Гриценко", "Ольга Гриценко"]);
    });

    it("lists one client's repairs only", async () => {
        await intake(PHONES.client);
        await intake(PHONES.client2);
        const r = await json(await jobsGet(jsonRequest(`/api/jobs?${new URLSearchParams({ client: PHONES.client2 })}`, "GET") as NextRequest));
        expect(r.body.total).toBe(1);
        expect(r.body.items).toMatchObject([{ clientPhone: PHONES.client2 }]);
    });
});
