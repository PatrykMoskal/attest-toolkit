import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  path.join(root, "node_modules/vitest/vitest.mjs"),
  path.join(root, "node_modules/vitest/dist/cli.js"),
];

const vitestCli = candidates.find((p) => existsSync(p));
if (!vitestCli) {
  console.error("vitest CLI not found; run pnpm install at the repo root.");
  process.exit(1);
}

const result = spawnSync(process.execPath, [vitestCli, ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: process.cwd(),
});

process.exit(result.status ?? 1);
