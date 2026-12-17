// Persistent local MongoDB replica set for development (transactions need a replica set).
// Usage: npm run db:dev — prints the MONGODB_URI to put in .env.local (database dev_saeco, port 27018, data in .data/mongo).
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { mkdirSync } from "node:fs";
import path from "node:path";

const dbPath = path.resolve(".data/mongo");
mkdirSync(dbPath, { recursive: true });

const repl = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger", dbName: "dev_saeco" },
    instanceOpts: [{ port: 27018, dbPath }],
});
console.log(`MONGODB_URI=${repl.getUri("dev_saeco")}`);
console.log("Local dev database is running. Press Ctrl+C to stop.");

const stop = async () => {
    await repl.stop();
    process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
