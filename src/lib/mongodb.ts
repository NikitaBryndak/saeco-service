import mongoose from "mongoose";

/** Isolated database for every non-production environment (Vercel Preview, local dev). */
export const DEV_DB_NAME = "dev_saeco";

/**
 * Resolves the effective MongoDB URI for this environment.
 * The database name is the first path segment after the authority (ignoring the query string):
 * - Vercel production with a bare cluster URI → Atlas default database.
 * - Anything else with a bare URI → `dev_saeco`, so non-production never touches production data.
 * A URI that already names a database is respected as-is.
 */
export function resolveMongoUri(uri: string): string {
    if (!uri) return uri;
    const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//i, "");
    const hostPart = withoutScheme.split("?")[0].split("@").pop() as string;
    const slashIdx = hostPart.indexOf("/");
    const dbSegment = slashIdx === -1 ? "" : hostPart.slice(slashIdx + 1).split("/")[0];
    if (!dbSegment && process.env.VERCEL_ENV !== "production") {
        const qIdx = uri.indexOf("?");
        const prefix = (qIdx === -1 ? uri : uri.slice(0, qIdx)).replace(/\/$/, "");
        return `${prefix}/${DEV_DB_NAME}${qIdx === -1 ? "" : uri.slice(qIdx)}`;
    }
    return uri;
}

type MongooseCache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
declare global {
    var mongooseCache: MongooseCache | undefined;
}
const cached: MongooseCache = global.mongooseCache ?? { conn: null, promise: null };
if (!global.mongooseCache) global.mongooseCache = cached;

/** Connects lazily (the URI is read at call time so importing this module never throws during `next build`). */
export async function connectToDatabase(): Promise<typeof mongoose> {
    if (cached.conn) return cached.conn;
    const raw = process.env.MONGODB_URI || "";
    if (!raw) throw new Error("Please define the MONGODB_URI environment variable");
    if (!cached.promise) cached.promise = mongoose.connect(resolveMongoUri(raw), { bufferCommands: false });
    try {
        cached.conn = await cached.promise;
    } catch (e) {
        cached.promise = null;
        throw e;
    }
    return cached.conn;
}

/** Runs `operation` in a transaction (needs a replica set: Atlas and the local dev DB both are one). */
export async function withTransaction<T>(operation: (session: mongoose.ClientSession) => Promise<T>): Promise<T> {
    await connectToDatabase();
    const session = await mongoose.startSession();
    try {
        let result!: T;
        await session.withTransaction(async () => {
            result = await operation(session);
        });
        return result;
    } finally {
        await session.endSession();
    }
}
