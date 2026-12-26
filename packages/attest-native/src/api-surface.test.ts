import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  TurboModuleRegistry: { getEnforcing: () => ({}) },
}));

// Freezes the public surface (SPEC 7.12) of the built entry. turbo makes `test` depend on `build`,
// so lib/module and lib/typescript exist;
// run `pnpm build` first when running vitest directly.
it("exports exactly the documented runtime API", async () => {
  // @ts-expect-error bob emits no .d.ts beside lib/module (types live in lib/typescript, checked below).
  const mod = await import("../lib/module/index.js");
  expect(Object.keys(mod).sort()).toEqual([
    "AttestClient",
    "AttestError",
    "default",
    "toAttestError",
  ]);
});

// lib/typescript is tsc output spread over many files, so read the exports with the compiler API.
it("declares exactly the documented names, types included", () => {
  const entry = fileURLToPath(new URL("../lib/typescript/index.d.ts", import.meta.url));
  const program = ts.createProgram([entry], { skipLibCheck: true });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  expect(source).toBeDefined();
  const moduleSymbol = checker.getSymbolAtLocation(source!);
  expect(moduleSymbol).toBeDefined();
  const names = checker
    .getExportsOfModule(moduleSymbol!)
    .map((s) => s.getName())
    .sort();
  expect(names).toEqual([
    "AttestClient",
    "AttestClientConfigure",
    "AttestError",
    "AttestErrorCode",
    "AttestFetchInit",
    "AttestMockVerdict",
    "AttestationMode",
    "SignRequestParams",
    "default",
    "toAttestError",
  ]);
});
