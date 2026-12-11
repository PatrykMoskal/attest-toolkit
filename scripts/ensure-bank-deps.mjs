import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const required = [
  "packages/attest-core/dist/index.js",
  "packages/attest-store-memory/dist/index.js",
  "packages/attest-middleware-express/dist/index.js",
  "packages/attest-apple/dist/index.js",
  "packages/attest-google/dist/index.js",
  "packages/attest-store-redis/dist/index.js",
];

const missing = required.filter((rel) => !existsSync(path.join(root, rel)));
if (missing.length === 0) {
  process.exit(0);
}

console.log("Building attest packages (first run or after clean)...");
const result = spawnSync("pnpm", ["exec", "turbo", "run", "build", "--filter=bank-server^..."], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
