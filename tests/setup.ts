import { beforeAll, afterAll, afterEach } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

// Isolated in-memory replica set per test file (transactions need a replica set).
// Started BEFORE app modules are evaluated so connectToDatabase() sees the URI.
const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const testUri = mongod.getUri("saeco_test");
process.env.MONGODB_URI = testUri;
process.env.NEXTAUTH_SECRET = "test-secret-test-secret-test-secret";
process.env.NEXTAUTH_URL = "http://localhost:3000";
delete process.env.KYIVSTAR_CLIENT_ID;
delete process.env.KYIVSTAR_CLIENT_SECRET;
delete process.env.KYIVSTAR_ALPHA_NAME;

beforeAll(async () => {
  await mongoose.connect(testUri);
}, 180_000);

// Isolate tests: wipe every collection after each test (indexes stay).
afterEach(async () => {
  const db = mongoose.connection.db;
  if (!db) return;
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  await Promise.all(collections.map((c) => db.collection(c.name).deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});
