import { describe, it, expect, afterEach } from "vitest";
import { resolveMongoUri, DEV_DB_NAME } from "@/lib/mongodb";

describe("resolveMongoUri", () => {
    const original = process.env.VERCEL_ENV;
    afterEach(() => {
        if (original === undefined) delete process.env.VERCEL_ENV;
        else process.env.VERCEL_ENV = original;
    });

    it("appends the dev database to a bare URI outside production", () => {
        delete process.env.VERCEL_ENV;
        expect(resolveMongoUri("mongodb://u:p@host:27017")).toBe(`mongodb://u:p@host:27017/${DEV_DB_NAME}`);
        expect(resolveMongoUri("mongodb://u:p@host:27017/")).toBe(`mongodb://u:p@host:27017/${DEV_DB_NAME}`);
        process.env.VERCEL_ENV = "preview";
        expect(resolveMongoUri("mongodb+srv://u:p@cluster.mongodb.net")).toBe(`mongodb+srv://u:p@cluster.mongodb.net/${DEV_DB_NAME}`);
    });

    it("inserts the dev database before the query string", () => {
        delete process.env.VERCEL_ENV;
        expect(resolveMongoUri("mongodb+srv://u:p@c.mongodb.net/?retryWrites=true&w=majority")).toBe(`mongodb+srv://u:p@c.mongodb.net/${DEV_DB_NAME}?retryWrites=true&w=majority`);
    });

    it("leaves a bare URI untouched in production", () => {
        process.env.VERCEL_ENV = "production";
        expect(resolveMongoUri("mongodb+srv://u:p@c.mongodb.net")).toBe("mongodb+srv://u:p@c.mongodb.net");
    });

    it("respects a URI that names a database, in any environment", () => {
        delete process.env.VERCEL_ENV;
        expect(resolveMongoUri("mongodb://h:27017/custom?x=1")).toBe("mongodb://h:27017/custom?x=1");
        process.env.VERCEL_ENV = "production";
        expect(resolveMongoUri("mongodb://h:27017/custom")).toBe("mongodb://h:27017/custom");
    });

    it("does not mistake an '@' or '/' inside credentials for the database segment", () => {
        delete process.env.VERCEL_ENV;
        expect(resolveMongoUri("mongodb://user:p%40ss@host")).toBe(`mongodb://user:p%40ss@host/${DEV_DB_NAME}`);
    });

    it("returns an empty string unchanged", () => {
        expect(resolveMongoUri("")).toBe("");
    });
});
