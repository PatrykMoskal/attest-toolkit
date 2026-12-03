import { describe, expect, it } from "vitest";
import { CONSUME_NONCE_SCRIPT, COMPARE_AND_SET_COUNTER_SCRIPT } from "./lua.js";

describe("lua scripts", () => {
  it("defines consume nonce script", () => {
    expect(CONSUME_NONCE_SCRIPT).toContain("reused");
    expect(CONSUME_NONCE_SCRIPT).toContain("unknown");
  });

  it("defines compare and set script", () => {
    expect(COMPARE_AND_SET_COUNTER_SCRIPT).toContain("counter");
  });
});