import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
let podspecPath;
try {
  podspecPath = require.resolve(
    "react-native/sdks/hermes-engine/hermes-engine.podspec",
  );
} catch {
  process.exit(0);
}

const marker = "PATCHED_ATTEST_NO_VISIONOS";
let src = readFileSync(podspecPath, "utf8");
if (src.includes(marker)) {
  process.exit(0);
}

src = src.replace(
  /spec\.platforms\s*=\s*\{[^}]*visionos[^}]*\}/,
  'spec.platforms   = { :osx => "10.13", :ios => "15.1" }',
);
src = src.replace(/\n\s*spec\.visionos\.[^\n]+\n/g, "\n");
src = src.replace(/\n\s*ss\.visionos\.[^\n]+\n/g, "\n");

if (!src.includes(marker)) {
  src = `# ${marker} — allows CocoaPods < 1.15\n` + src;
}

writeFileSync(podspecPath, src);
console.log("patched hermes-engine.podspec for older CocoaPods");