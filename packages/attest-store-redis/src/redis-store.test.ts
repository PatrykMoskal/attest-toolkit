import { describe, expect, it } from "vitest";
import {
  ADVANCE_COUNTER_SCRIPT,
  CONSUME_NONCE_SCRIPT,
  SAVE_KEY_SCRIPT,
} from "./lua.js";

describe("lua scripts", () => {
  it("consume checks purpose before use", () => {
    expect(CONSUME_NONCE_SCRIPT).toContain('HGET", key, "purpose"');
    expect(CONSUME_NONCE_SCRIPT.indexOf("purpose")).toBeLessThan(
      CONSUME_NONCE_SCRIPT.indexOf('HSET", key, "used"'),
    );
  });

  it("saveKey never overwrites", () => {
    expect(SAVE_KEY_SCRIPT).toContain('"EXISTS", key) == 1');
  });

  it("advanceCounter keeps the max", () => {
    expect(ADVANCE_COUNTER_SCRIPT).toContain("if next > current");
  });
});
