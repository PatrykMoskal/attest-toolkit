import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  path.join(root, "node_modules/tsx/dist/cli.mjs"),
  path.join(root, "node_modules/tsx/dist/cli.js"),
];

const tsxCli = candidates.find((p) => existsSync(p));
if (!tsxCli) {
  console.error(
    "tsx not found. From the repo root run: pnpm install",
  );
  process.exit(1);
}

const entry = process.argv[2];
if (!entry) {
  console.error("Usage: node scripts/run-tsx.mjs <entry.ts>");
  process.exit(1);
}

const watch = process.argv.includes("--watch");
const entryPath = path.resolve(process.cwd(), entry);
const tsxArgs = watch ? ["watch", entryPath] : [entryPath];

const result = spawnSync(process.execPath, [tsxCli, ...tsxArgs], {
  stdio: "inherit",
  cwd: process.cwd(),
});

process.exit(result.status ?? 1);