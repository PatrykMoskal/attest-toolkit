import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Freezes the public surface of the built package (SPEC 7.12).
it("exports exactly the documented runtime API", async () => {
  const mod = await import("../dist/index.js");
  expect(Object.keys(mod).sort()).toEqual([
    "createGoogleApiDecodeHooks",
    "createPlayIntegrityDecodeHooks",
    "verifyAndroidToken",
  ]);
});

it("declares exactly the documented names, types included", () => {
  const dts = readFileSync(new URL("../dist/index.d.ts", import.meta.url), "utf8");
  const clause = dts.slice(dts.lastIndexOf("export {")).match(/export \{([^}]*)\}/)![1]!;
  const names = clause
    .split(",")
    .map((n) =>
      n
        .trim()
        .replace(/^type /, "")
        .replace(/^.* as /, ""),
    )
    .filter(Boolean)
    .sort();
  expect(names).toEqual([
    "GoogleApiDecodeOptions",
    "GoogleDecodeHooks",
    "GoogleVerifierConfig",
    "PlayIntegrityClientLike",
    "PlayIntegrityPayload",
    "createGoogleApiDecodeHooks",
    "createPlayIntegrityDecodeHooks",
    "verifyAndroidToken",
  ]);
});
