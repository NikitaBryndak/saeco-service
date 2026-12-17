import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": path.join(root, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["./tests/setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 180_000, // first run downloads the mongod binary for mongodb-memory-server
    // One in-memory replica set per worker file; keep workers few so Windows does not spawn a mongod storm.
    pool: "forks",
    poolOptions: { forks: { maxForks: 3 } },
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "src/models/**/*.ts", "src/config/**/*.ts", "src/shared/**/*.ts", "src/app/api/**/*.ts", "src/proxy.ts"],
      exclude: ["**/*.d.ts"],
    },
  },
});
