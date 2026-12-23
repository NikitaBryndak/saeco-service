import User from "@/models/user";
import { connectToDatabase } from "@/lib/mongodb";

/**
 * The client registry: every repair, loaner and receipt belongs to one of these records, keyed by phone.
 * A record is a user account; one made by staff or the public form has no password until its owner claims it.
 */
export interface Client {
    name: string;
    phoneNumber: string;
}

const PAGE_SIZE = 20;

/** Registers the phone unless it is already known; an existing record is returned untouched. */
export async function ensureClient(phoneNumber: string, name: string): Promise<Client & { created: boolean }> {
    await connectToDatabase();
    const { upsertedCount } = await User.updateOne({ phoneNumber }, { $setOnInsert: { phoneNumber, name, role: "client" } }, { upsert: true });
    if (upsertedCount) return { name, phoneNumber, created: true };
    const existing = await User.findOne({ phoneNumber }, { name: 1 }).orFail().lean();
    return { name: existing.name, phoneNumber, created: false };
}

/** Accounts with the client role. Every word must match the name; a phone-like query matches the digits. */
export async function searchClients(q: string, page: number): Promise<{ items: Client[]; total: number }> {
    await connectToDatabase();
    const query = q.trim();
    const digits = query.replace(/\D/g, "");
    const match = /^[\d\s()+-]+$/.test(query)
        ? [{ phoneNumber: new RegExp(digits || "^$") }]
        : query.split(/\s+/).map((word) => ({ name: new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }));
    const filter = { role: "client", ...(match.length ? { $and: match } : {}) };
    const [users, total] = await Promise.all([
        User.find(filter, { _id: 0, name: 1, phoneNumber: 1 }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
        User.countDocuments(filter),
    ]);
    return { items: users.map(({ name, phoneNumber }) => ({ name, phoneNumber })), total };
}
