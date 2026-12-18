import mongoose from "mongoose";
import { connectToDatabase } from "../src/lib/mongodb";
import { catalogCodeIndexStatus } from "../src/models/catalogItem";

const expected = process.argv[2];
if (!expected) throw new Error("Usage: node --import tsx scripts/provision-catalog.mts <expected-database>");
try {
    await connectToDatabase();
    if (mongoose.connection.name !== expected) throw new Error("Connected database does not match the requested target");
    const catalog = mongoose.model("CatalogItem");
    await catalog.createIndexes();
    if (await catalogCodeIndexStatus() !== "ready") throw new Error("Required catalog index is not ready");
    console.log(`Catalog indexes provisioned in ${expected}.`);
} finally {
    await mongoose.disconnect();
}
