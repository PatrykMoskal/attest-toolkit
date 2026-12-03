import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iosDir = path.join(root, "examples/bank-host/ios");

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: false });
  if (r.status !== 0) {
    process.exit(r.status ?? 1);
  }
}

run("node", [path.join(root, "scripts/patch-hermes-podspec.mjs")], root);
run("node", [path.join(root, "scripts/patch-simulator-open.mjs")], root);

const podVersion = spawnSync("pod", ["--version"], { encoding: "utf8" });
const version = podVersion.stdout?.trim() ?? "0";
const majorMinor = version.split(".").map(Number);
const podOk =
  majorMinor[0] > 1 ||
  (majorMinor[0] === 1 && (majorMinor[1] ?? 0) >= 15);

console.log(`Running pod install (system CocoaPods ${version})`);
const podInstall = spawnSync("pod", ["install"], { cwd: iosDir, stdio: "inherit" });
if (podInstall.status !== 0 && !podOk) {
  console.log("pod install failed; trying bundle exec (Gemfile in ios/)...");
  const bundleCheck = spawnSync("bundle", ["check"], { cwd: iosDir });
  if (bundleCheck.status !== 0) {
    run("bundle", ["install"], iosDir);
  }
  run("bundle", ["exec", "pod", "install"], iosDir);
} else if (podInstall.status !== 0) {
  process.exit(podInstall.status ?? 1);
}

console.log("CocoaPods install finished. Open BankHost.xcworkspace for Xcode.");