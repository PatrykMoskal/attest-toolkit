import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  TurboModuleRegistry: {
    getEnforcing: () => {
      throw new Error("native module missing");
    },
  },
}));

it("importing the package does not throw without the native module", async () => {
  const mod = await import("./index");
  expect(mod.AttestClient).toBeDefined();
  expect(() => mod.getAttestModule()).toThrow(expect.objectContaining({ code: "E_UNSUPPORTED" }));
  await expect(mod.AttestClient.isSupported()).rejects.toMatchObject({ code: "E_UNSUPPORTED" });
});
