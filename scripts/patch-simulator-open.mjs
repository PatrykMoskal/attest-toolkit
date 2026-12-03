import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
let pkgPath;
try {
  pkgPath = path.dirname(
    require.resolve("@react-native-community/cli-platform-apple/package.json"),
  );
} catch {
  process.exit(0);
}

const target = path.join(
  pkgPath,
  "build/commands/runCommand/runOnSimulator.js",
);
if (!existsSync(target)) {
  process.exit(0);
}

const marker = "PATCHED_ATTEST_SIMULATOR_OPEN";
let src = readFileSync(target, "utf8");
if (src.includes(marker)) {
  const fixed = src.replace(
    "_fs().default.existsSync",
    "_fs().existsSync",
  );
  if (fixed !== src) {
    writeFileSync(target, fixed);
    console.log("fixed fs.existsSync in RN Simulator patch");
  }
  process.exit(0);
}

const needle =
  "_child_process().default.execFileSync('open', [`${activeDeveloperDir}/Applications/Simulator.app`, '--args', '-CurrentDeviceUDID', simulator.udid]);";
const replacement = `// ${marker}
  const simulatorApp = activeDeveloperDir + '/Applications/Simulator.app';
  if (_fs().existsSync(simulatorApp)) {
    _child_process().default.execFileSync('open', [simulatorApp, '--args', '-CurrentDeviceUDID', simulator.udid]);
  } else {
    _cliTools().logger.warn('Simulator.app not found at ' + simulatorApp + '. Booting headless via simctl (install Simulator in Xcode or free disk for xcodebuild -downloadPlatform iOS).');
    if (simulator.state !== 'Booted') {
      bootSimulator(simulator);
    }
  }`;

if (!src.includes(needle)) {
  console.warn("patch-simulator-open: RN CLI layout changed; skip patch");
  process.exit(0);
}

src = src.replace(
  "function _child_process() {",
  `function _fs() {
  const data = require('fs');
  _fs = function () { return data; };
  return data;
}
function _child_process() {`,
);
src = src.replace(needle, replacement);
writeFileSync(target, src);
console.log("patched @react-native-community/cli-platform-apple (Simulator.app optional)");