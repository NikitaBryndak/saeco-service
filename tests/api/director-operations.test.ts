import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { Types } from "mongoose";
import * as operationsRoute from "@/app/api/director/operations/route";
import DashboardHome from "@/app/dashboard/page";
import DirectorPage from "@/app/dashboard/director/page";
import DirectorReviewPage from "@/app/dashboard/director-review/page";
import * as jobs from "@/app/api/jobs/route";
import { GET as jobDetail } from "@/app/api/jobs/[id]/route";
import { POST as action } from "@/app/api/jobs/[id]/actions/route";
import { POST as claimNext } from "@/app/api/jobs/claim-next/route";
import { POST as note } from "@/app/api/jobs/[id]/notes/route";
import * as attachments from "@/app/api/jobs/[id]/attachments/route";
import * as attachment from "@/app/api/jobs/[id]/attachments/[aid]/route";
import { GET as related } from "@/app/api/jobs/[id]/related/route";
import { GET as stats } from "@/app/api/jobs/stats/route";
import { GET as workload } from "@/app/api/jobs/workload/route";
import { GET as masters } from "@/app/api/masters/route";
import { GET as catalog } from "@/app/api/catalog/route";
import { findPageForPath, homePathFor } from "@/config/access";
import { listDirectorOperations } from "@/lib/repair/operations";
import { navGroups } from "@/components/cabinet/nav";
import Role from "@/models/role";
import ServiceJob from "@/models/serviceJob";
import { actorOf, jsonRequest, makeCast, makeUser, params, signInAs } from "../helpers";

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
const path = "/api/director/operations";
const get = (query = "") => operationsRoute.GET(jsonRequest(path + query, "GET"));
let cast: Awaited<ReturnType<typeof makeCast>>;
beforeEach(async () => { cast = await makeCast(); });

async function makeDirector(groups = ["director"], pageOverrides: Record<string, boolean> = {}, slug = "ops-reader") {
    await Role.create({ slug, name: "Ops Reader", groups, pageOverrides });
    return makeUser("+380****0100", slug);
}

async function twoMachines() {
    return ServiceJob.create([cast.master, cast.master2].map((master, i) => ({
        number: `R-00000${i + 1}`, publicToken: `private-token-${i}`, source: "walk_in", status: "diagnosing",
        clientName: "private-client", clientPhone: cast.client.phoneNumber, description: "private-description",
        receivedAt: new Date("2020-01-01"), assignedMaster: master.phoneNumber, assignedMasterName: master.name,
        device: { brand: i === 0 ? "Saeco" : "  pHiLiPs  ", model: "Xelsis", serial: "private-serial" }, workNote: "private-work-note",
        intakeNote: "private-intake-note", receivedBy: cast.manager.phoneNumber,
    })));
}

const jobRequest = (suffix = "", method = "GET", body?: unknown) => new NextRequest(jsonRequest(`/api/jobs${suffix}`, method, body));

describe("director-only permissions", () => {
    it("requires a real role grant, not an admin or director title or a stale session grant", async () => {
        await Role.updateOne({ slug: "director" }, { $set: { "pageOverrides.director-ops": false } });
        const noGrant = await makeUser(cast.admin.phoneNumber.slice(0, -3) + "100", "director");
        await signInAs(null);
        expect((await get()).status).toBe(401);
        for (const user of [cast.client, cast.master, cast.manager, cast.admin, noGrant]) {
            await signInAs(user, { allowedPages: ["director-ops"] });
            expect((await get("?unrecognized=1")).status).toBe(403);
            await expect(listDirectorOperations({}, await actorOf(user))).rejects.toMatchObject({ status: 403 });
        }
    });

    it("can read across masters but receives only the exact queue DTO and no existing capabilities", async () => {
        const director = await makeDirector();
        const [first, second] = await twoMachines();
        const { scopes } = await actorOf(director);
        expect(scopes).toEqual(["director-ops"]);
        expect(findPageForPath("/dashboard/director")?.slug).toBe("director-ops");
        expect(homePathFor(scopes)).toBe("/dashboard/director");
        expect(navGroups(scopes).flatMap((group) => group.pages.map((page) => page.slug))).toEqual(scopes);
        expect(Object.keys(operationsRoute)).toEqual(["GET"]);
        await signInAs(director);
        const head = await operationsRoute.GET(jsonRequest(path, "HEAD"));
        expect([head.status, head.headers.get("allow")]).toEqual([405, "GET"]);
        const response = await get();
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toContain("no-store");
        const dto = await response.json();
        expect(Object.keys(dto).sort()).toEqual(["asOf", "counts", "items", "limit", "page", "total"]);
        expect(dto.items).toEqual([first, second].sort((a, b) => a.id.localeCompare(b.id)).map((job) => ({
            id: job.id, ticket: job.number, brand: job.id === first.id ? "Saeco" : "Philips", model: null, status: "diagnosing", urgency: "normal",
            bucket: "bench_not_recorded", custody: "on_site", assigned: true, receivedAt: "2020-01-01T00:00:00.000Z",
            benchStartedAt: null, repairStartedAt: null, closedAt: null,
            intakeAge: { days: expect.any(Number), tone: "red" },
        })));
        expect(dto.counts).toMatchObject({ total: 2, knownOnSite: 2, unresolved: 0 });
        expect(JSON.stringify(dto)).not.toMatch(/private-|380\*|Майстер|Менеджер/);

        const id = first.id;
        const aid = new Types.ObjectId().toHexString();
        const detail = params({ id });
        const file = params({ id, aid });
        const before = await ServiceJob.findById(id).lean();
        const oldEndpoints = [
            ["list", () => jobs.GET(jobRequest())], ["detail", () => jobDetail(jobRequest(`/${id}`), detail)],
            ["create", () => jobs.POST(jobRequest("", "POST", {}))],
            ["assign", () => action(jobRequest(`/${id}/actions`, "POST", { action: "assign", masterPhone: cast.master2.phoneNumber }), detail)],
            ["bench", () => action(jobRequest(`/${id}/actions`, "POST", { action: "start_bench" }), detail)],
            ["claim-next", () => claimNext(jobRequest("/claim-next", "POST"))],
            ["notes", () => note(jobRequest(`/${id}/notes`, "POST", { text: "note" }), detail)],
            ["attachments list", () => attachments.GET(jobRequest(`/${id}/attachments`), detail)],
            ["upload", () => attachments.POST(jobRequest(`/${id}/attachments`, "POST"), detail)],
            ["attachment read", () => attachment.GET(jobRequest(`/${id}/attachments/${aid}`), file)],
            ["attachment update", () => attachment.PATCH(jobRequest(`/${id}/attachments/${aid}`, "PATCH", {}), file)],
            ["attachment delete", () => attachment.DELETE(jobRequest(`/${id}/attachments/${aid}`, "DELETE"), file)],
            ["related", () => related(jobRequest(`/${id}/related`), detail)],
            ["stats", () => stats(jobRequest("/stats"))], ["workload", () => workload(jobRequest("/workload"))],
            ["masters", () => masters(jobRequest("/masters"))], ["catalog", () => catalog(jobRequest())],
        ] as const;
        for (const [name, execute] of oldEndpoints) expect((await execute()).status, name).toBe(403);
        expect(await ServiceJob.findById(id).lean()).toEqual(before);
    });

    it("uses Mongo's observation clock for receipts even when the application clock is stale", async () => {
        const director = await makeDirector();
        await signInAs(director);
        const [first, second] = await twoMachines();
        const db = ServiceJob.db.db!;
        const { localTime: recent } = await db.command({ hello: 1 }) as { localTime: Date };
        const day = 86_400_000;
        await ServiceJob.updateOne({ _id: first._id }, { $set: { receivedAt: recent } });
        await ServiceJob.updateOne({ _id: second._id }, { $set: { receivedAt: new Date(recent.getTime() + day) } });
        const stale = new Date(recent.getTime() - 2 * day);

        vi.useFakeTimers({ toFake: ["Date"] }); // Leave Mongo's driver timers and the fixture process running.
        try {
            vi.setSystemTime(stale);
            const response = await get();
            const dto = await response.json();
            expect(response.status).toBe(200);
            expect(dto.counts).toMatchObject({ total: 2, knownOnSite: 1, unresolved: 1 });
            expect(dto.items).toMatchObject([
                { id: first.id, bucket: "bench_not_recorded", receivedAt: recent.toISOString(), intakeAge: { days: expect.any(Number), tone: "normal" } },
                { id: second.id, bucket: "verify_intake", receivedAt: null, intakeAge: null },
            ]);
            const { localTime: after } = await db.command({ hello: 1 }) as { localTime: Date };
            expect(Date.parse(dto.asOf)).toBeGreaterThanOrEqual(recent.getTime());
            expect(Date.parse(dto.asOf)).toBeLessThanOrEqual(after.getTime());
        } finally {
            vi.useRealTimers();
        }
    });

    it("routes director-only sessions to a protected page without fetching repair data", async () => {
        const director = await makeDirector();
        await signInAs(cast.admin, { allowedPages: ["director-ops"] });
        await expect(DirectorPage()).rejects.toMatchObject({ digest: expect.stringContaining(";/;") });
        await signInAs(director);
        await expect(DashboardHome()).rejects.toMatchObject({ digest: expect.stringContaining(";/dashboard/director;") });
        await expect(DirectorReviewPage()).rejects.toMatchObject({ digest: expect.stringContaining(";/;") });
        const aggregate = vi.spyOn(ServiceJob, "aggregate");
        try {
            await expect(DirectorPage()).resolves.toBeDefined();
            expect(aggregate).not.toHaveBeenCalled();
        } finally {
            aggregate.mockRestore();
        }
    });

    it("allows a delegated reviewer to open review without queue access", async () => {
        const reviewer = await makeDirector([], { "director-review": true }, "review-only");
        await signInAs(reviewer);
        await expect(DashboardHome()).rejects.toMatchObject({ digest: expect.stringContaining(";/dashboard/director-review;") });
        await expect(DirectorReviewPage()).resolves.toBeDefined();
        await expect(DirectorPage()).rejects.toMatchObject({ digest: expect.stringContaining(";/;") });
        expect((await get()).status).toBe(403);
    });

    it("composes with separately granted scopes and rejects disabled and token actors", async () => {
        const dual = await makeDirector(["workshop"], { "director-ops": true });
        await twoMachines();
        await signInAs(dual, { disabled: true });
        expect((await get()).status).toBe(401);
        const actor = await actorOf(dual);
        expect(actor.scopes).toEqual(["workshop-queue", "director-ops"]);
        await expect(listDirectorOperations({}, { ...actor, via: "token" })).rejects.toMatchObject({ status: 403 });
        await signInAs(dual);
        expect((await (await get()).json()).total).toBe(2);
        const legacyList = await jobs.GET(jobRequest());
        expect(legacyList.status).toBe(200);
        expect((await legacyList.json()).items).toEqual([]);
        expect((await jobs.POST(jobRequest("", "POST", {}))).status).toBe(403);
    });

    it("rejects ambiguous, unknown and out-of-bounds query input before the read", async () => {
        const director = await makeDirector();
        await signInAs(director);
        const aggregate = vi.spyOn(ServiceJob, "aggregate");
        try {
            for (const query of ["?limit=51", "?page=101", "?page=0", "?page=1.5", "?page=1e1", "?limit=", "?page=1&page=2", "?view=other", "?bucket=other", "?mine=true", "?assignee=123"]) {
                expect((await get(query)).status, query).toBe(400);
            }
            await expect(listDirectorOperations({ page: 101 }, await actorOf(director))).rejects.toMatchObject({ status: 400 });
            expect(aggregate).not.toHaveBeenCalled();
        } finally {
            aggregate.mockRestore();
        }
    });
});
