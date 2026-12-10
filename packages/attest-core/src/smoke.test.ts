import * as core from "./index.js";
import { ATTEST_HEADERS } from "./types.js";
import { describe, expect, it } from "vitest";

describe("package exports", () => {
  it("re-exports public API", () => {
    expect(core.computeClientHash).toBeTypeOf("function");
    expect(core.require).toBeTypeOf("function");
    expect(ATTEST_HEADERS.platform).toBe("X-Attest-Platform");
  });
});
