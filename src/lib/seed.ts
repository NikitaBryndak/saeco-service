import bcrypt from "bcryptjs";
import Role from "@/models/role";
import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";
import { SYSTEM_ROLE_SEEDS } from "@/config/access";
import { invalidateRoleCache } from "@/lib/role-cache";
import { BCRYPT_SALT_ROUNDS } from "@/config/constants";
import { normalizePhone } from "@/lib/phone";

/** Inserts missing system roles and enrolls existing system admins in new service areas without replacing page overrides. */
export async function seedSystemRoles(): Promise<{ created: string[] }> {
    await connectToDatabase();
    const created: string[] = [];
    for (const [slug, seed] of Object.entries(SYSTEM_ROLE_SEEDS)) {
        const res = await Role.updateOne({ slug }, { $setOnInsert: { slug, name: seed.name, description: seed.description, groups: seed.groups, pageOverrides: {}, isSystem: true } }, { upsert: true });
        if (res.upsertedCount === 1) created.push(slug);
    }
    await Role.updateOne({ slug: "admin", isSystem: true }, { $addToSet: { groups: { $each: ["service-management", "finance"] } } });
    await Role.updateOne({ slug: "director", isSystem: true }, { $addToSet: { groups: { $each: ["director", "service-management"] } } });
    invalidateRoleCache();
    return { created };
}

/** Creates the first administrator (idempotent by phone). Never overwrites an existing account. */
export async function seedAdmin(phoneInput: string, password: string, name = "Адміністратор"): Promise<{ created: boolean; phoneNumber: string }> {
    const phone = normalizePhone(phoneInput);
    if (!phone) throw new Error(`Invalid phone number: ${phoneInput}`);
    await connectToDatabase();
    const hash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const res = await User.updateOne({ phoneNumber: phone }, { $setOnInsert: { phoneNumber: phone, name, password: hash, role: "admin", active: true } }, { upsert: true });
    return { created: res.upsertedCount === 1, phoneNumber: phone };
}
