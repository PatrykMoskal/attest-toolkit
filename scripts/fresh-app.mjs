// Creates a fresh React Native app outside the repo, installs the packed
// @attest-toolkit/native tarball with npm, and type-checks, bundles and builds it.
// Usage: node scripts/fresh-app.mjs <0.76.3|0.89.1> <android|ios>
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = new Map([
  ["0.76.3", "15.0.1"],
  ["0.89.1", "21.1.2"],
]);
const PLATFORMS = ["android", "ios"];

const APP = `import AttestClient, {AttestError} from '@attest-toolkit/native';
import React from 'react';
import {Button} from 'react-native';

export default function App(): React.JSX.Element {
  const configure = () =>
    AttestClient.configure({baseUrl: 'https://example.com', mode: 'mock'}).catch(
      (e: unknown) => console.warn(e instanceof AttestError ? e.code : 'unknown'),
    );
  return <Button title="Configure" onPress={configure} />;
}
`;

export function parseArgs(argv) {
  const [rn, platform] = argv;
  const cli = CLI.get(rn);
  if (argv.length !== 2 || !cli || !PLATFORMS.includes(platform)) {
    throw new Error(`usage: fresh-app.mjs <${[...CLI.keys()].join("|")}> <${PLATFORMS.join("|")}>`);
  }
  return { rn, cli, platform };
}

function run(cmd, args, cwd) {
  console.log(`> ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
}

function build({ rn, cli, platform }, tmp) {
  const pkg = path.join(root, "packages/attest-native");
  if (!existsSync(path.join(pkg, "lib/module/index.js"))) {
    throw new Error("packages/attest-native/lib is missing: run pnpm build first");
  }
  const packs = path.join(tmp, "packs");
  mkdirSync(packs);
  run("pnpm", ["pack", "--pack-destination", packs], pkg);
  const tarball = path.join(packs, readdirSync(packs)[0]);

  const init = ["init", "FreshApp", "--version", rn, "--skip-install", "--skip-git-init"];
  run("npx", ["--yes", `@react-native-community/cli@${cli}`, ...init], tmp);
  const app = path.join(tmp, "FreshApp");
  run("npm", ["install", "--no-audit", "--no-fund"], app);
  run("npm", ["install", "--no-audit", "--no-fund", tarball], app);
  writeFileSync(path.join(app, "App.tsx"), APP);

  run("npx", ["tsc", "--noEmit"], app);
  const bundle = ["--entry-file", "index.js", "--bundle-output", path.join(tmp, "bundle.js")];
  run("npx", ["react-native", "bundle", "--platform", platform, "--dev", "false", ...bundle], app);

  if (platform === "android") {
    const args = [":app:assembleDebug", "-PreactNativeArchitectures=x86_64", "--no-daemon"];
    run("./gradlew", args, path.join(app, "android"));
    return;
  }
  const ios = path.join(app, "ios");
  run("pod", ["install"], ios);
  run(
    "xcodebuild",
    [
      ...["build", "-quiet", "-workspace", "FreshApp.xcworkspace", "-scheme", "FreshApp"],
      ...["-configuration", "Debug", "-destination", "generic/platform=iOS Simulator"],
      ...["-derivedDataPath", path.join(tmp, "derived"), "CODE_SIGNING_ALLOWED=NO"],
    ],
    ios,
  );
}

function main() {
  let tmp;
  try {
    const opts = parseArgs(process.argv.slice(2));
    // realpath: Metro does not resolve files through the /var symlink on macOS.
    tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "attest-fresh-")));
    build(opts, tmp);
  } catch (e) {
    console.error(`fresh-app FAILED: ${e.message}`);
    if (tmp) console.error(`kept for inspection: ${tmp}`);
    process.exit(1);
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log("fresh-app OK");
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
