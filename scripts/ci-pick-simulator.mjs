// Picks an iPhone simulator whose iOS runtime the default Xcode can target.
// Prints `platform=iOS Simulator,id=<udid>` on stdout; exits 1 if none fits.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** "26.2.1" -> [26, 2, 1]; only the leading numeric parts are kept. */
export function parseVersion(v) {
  return String(v)
    .split(".")
    .map((n) => Number.parseInt(n, 10))
    .filter((n) => Number.isFinite(n));
}

/** Numeric comparison, missing parts count as 0. */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const majorMinor = (v) => parseVersion(v).slice(0, 2).join(".");

/**
 * Pure selection. `runtimes` is `simctl list runtimes available -j`.runtimes,
 * `devices` is `simctl list devices available -j`.devices (keyed by runtime id).
 * Returns { udid, runtime } or null.
 */
export function pickSimulator(sdkVersion, runtimes, devices) {
  const candidates = [];
  for (const rt of runtimes) {
    if (rt.isAvailable === false) continue;
    if (!String(rt.identifier).includes(".iOS-")) continue;
    const dev = (devices[rt.identifier] ?? []).find(
      (d) => d.isAvailable !== false && d.name.startsWith("iPhone"),
    );
    if (dev) candidates.push({ version: rt.version, runtime: rt.identifier, udid: dev.udid });
  }
  const exact = candidates.find((c) => majorMinor(c.version) === majorMinor(sdkVersion));
  if (exact) return exact;
  const older = candidates
    .filter((c) => compareVersions(c.version, sdkVersion) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
  return older[0] ?? null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    console.error(`error: ${cmd} ${args.join(" ")} failed: ${r.stderr}`);
    process.exit(1);
  }
  return r.stdout;
}

function main() {
  const sdk = run("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"]).trim();
  const { runtimes } = JSON.parse(run("xcrun", ["simctl", "list", "runtimes", "available", "-j"]));
  const { devices } = JSON.parse(run("xcrun", ["simctl", "list", "devices", "available", "-j"]));
  const pick = pickSimulator(sdk, runtimes, devices);
  if (!pick) {
    console.error(`error: no available iPhone simulator for iOS SDK ${sdk}`);
    process.exit(1);
  }
  console.error(`SDK ${sdk}; using ${pick.runtime} (${pick.version})`);
  console.log(`platform=iOS Simulator,id=${pick.udid}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
