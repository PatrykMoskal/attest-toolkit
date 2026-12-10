// Packs every package, checks tarball contents, then installs the tarballs into
// throwaway projects (outside the repo) and loads them with import() and require().
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const fail = (msg) => {
  console.error(`pack-smoke FAILED: ${msg}`);
  process.exit(1);
};

const tmp = mkdtempSync(join(tmpdir(), "attest-pack-"));
const packs = join(tmp, "packs");
mkdirSync(packs);
// pnpm pack has no -r, so pack each package directory (this runs prepack, which copies LICENSE).
for (const d of readdirSync("packages")) {
  run("pnpm", ["pack", "--pack-destination", packs], join("packages", d));
}
const tarballs = readdirSync(packs).map((f) => join(packs, f));

for (const t of tarballs) {
  const files = run("tar", ["-tzf", t]).split("\n");
  if (files.some((f) => /\.test\.|__tests__\//.test(f))) fail(`${t} contains test files`);
  for (const need of ["package/LICENSE", "package/README.md"]) {
    if (!files.includes(need)) fail(`${t} lacks ${need}`);
  }
}

const pick = (...names) =>
  tarballs.filter((t) => names.some((n) => t.includes(`attest-toolkit-${n}-`)));
const server = ["core", "apple", "google", "middleware-express", "store-memory", "store-redis"];

function project(name, tars, extra = []) {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), '{"name":"smoke","private":true}');
  run("npm", ["install", "--no-audit", "--no-fund", ...tars, ...extra], dir);
  return dir;
}

// Project A: everything installed; each server package loads by import and require.
const a = project("a", pick(...server), ["express@4"]);
for (const n of server) {
  const pkg = `@attest-toolkit/${n}`;
  try {
    run("node", ["--input-type=module", "-e", `await import("${pkg}")`], a);
    run("node", ["-e", `require("${pkg}")`], a);
  } catch {
    fail(`${pkg} does not load in project A`);
  }
}

// Project B: no apple package. The middleware must still load (optional peer).
const b = project("b", pick("core", "google", "store-memory", "middleware-express"), ["express@4"]);
try {
  run("node", ["-e", `require("@attest-toolkit/middleware-express")`], b);
} catch {
  fail("middleware-express does not load without @attest-toolkit/apple (project B)");
}
rmSync(tmp, { recursive: true, force: true });
console.log("pack-smoke OK");
