import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  TurboModuleRegistry: { getEnforcing: () => ({}) },
}));

// Type exports are not checked here: lib/typescript/*.d.ts is emitted by tsc (not bundled) and is not built by `test`.
// Freezes the public runtime surface (SPEC 7.12). Imports the source entry:
// the built lib/module needs the react-native runtime, which vitest does not bundle.
it("exports exactly the documented runtime API", async () => {
  const mod = await import("./index.js");
  expect(Object.keys(mod).sort()).toEqual([
    "AttestClient",
    "AttestError",
    "default",
    "toAttestError",
  ]);
});
