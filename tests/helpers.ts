import bcrypt from "bcryptjs";
import { vi } from "vitest";
import { getServerSession } from "next-auth";
import User from "@/models/user";
import { seedSystemRoles } from "@/lib/seed";
import { invalidateRoleCache, getRoleBySlug } from "@/lib/role-cache";
import { allowedPagesForRole } from "@/lib/role-eval";

/** Cheap bcrypt cost for tests (production uses 12). Hashes made here are still real bcrypt hashes. */
export const TEST_PASSWORD = "correct-horse-battery";
const testHash = bcrypt.hashSync(TEST_PASSWORD, 4);

export async function seedRoles() {
    invalidateRoleCache();
    await seedSystemRoles();
    invalidateRoleCache();
}

export interface TestUser {
    phoneNumber: string;
    name: string;
    role: string;
}

export const PHONES = {
    admin: "+380670000001",
    manager: "+380670000002",
    manager2: "+380670000003",
    master: "+380670000004",
    master2: "+380670000005",
    client: "+380670000006",
    client2: "+380670000007",
} as const;

export async function makeUser(phoneNumber: string, role: string, name = `User ${phoneNumber.slice(-2)}`, extra: Record<string, unknown> = {}): Promise<TestUser> {
    await User.create({ phoneNumber, name, role, password: testHash, ...extra });
    return { phoneNumber, name, role };
}

/** Standard cast: one admin, two managers, two masters, two clients. */
export async function makeCast() {
    await seedRoles();
    return {
        admin: await makeUser(PHONES.admin, "admin", "Адмін"),
        manager: await makeUser(PHONES.manager, "manager", "Менеджер Ольга"),
        manager2: await makeUser(PHONES.manager2, "manager", "Менеджер Іван"),
        master: await makeUser(PHONES.master, "master", "Майстер Петро"),
        master2: await makeUser(PHONES.master2, "master", "Майстер Андрій"),
        client: await makeUser(PHONES.client, "client", "Клієнт Марія"),
        client2: await makeUser(PHONES.client2, "client", "Клієнт Олег"),
    };
}

/** Points the mocked next-auth session at a user (or at nobody). Requires `vi.mock("next-auth", …)` in the test file. */
export async function signInAs(user: TestUser | null, overrides: Record<string, unknown> = {}) {
    const mocked = vi.mocked(getServerSession);
    if (!user) {
        mocked.mockResolvedValue(null);
        return;
    }
    const role = await getRoleBySlug(user.role);
    mocked.mockResolvedValue({
        user: { name: user.name, phoneNumber: user.phoneNumber, role: user.role, allowedPages: allowedPagesForRole(role), disabled: false, ...overrides },
        expires: new Date(Date.now() + 3600_000).toISOString(),
    } as never);
}

export function jsonRequest(url: string, method: string, body?: unknown, headers: Record<string, string> = {}): Request {
    return new Request(`http://localhost${url}`, {
        method,
        headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
}

export function photoCreationRequest(url: string, input: unknown, photo = new File([
    Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=", "base64")),
], "intake.png", { type: "image/png" }), headers: Record<string, string> = {}): Request {
    const form = new FormData();
    form.set("data", JSON.stringify(input));
    form.set("file", photo);
    return new Request(`http://localhost${url}`, {
        method: "POST",
        headers: { host: "localhost", origin: "http://localhost", ...headers },
        body: form,
    });
}

import { actorFor, type Actor } from "@/lib/guards";

/** A service-level actor for a test user (same construction the API guard uses). */
export async function actorOf(user: TestUser): Promise<Actor> {
    return actorFor(user.phoneNumber, user.name, await getRoleBySlug(user.role));
}

export const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });
