import { describe, expect, it } from "vitest";
import { AttestDependencyError } from "./errors.js";

describe("AttestDependencyError (R8)", () => {
  it("is an Error with a stable name and a cause", () => {
    const cause = new Error("down");
    const e = new AttestDependencyError("google unavailable", { cause });
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(AttestDependencyError);
    expect(e.name).toBe("AttestDependencyError");
    expect(e.message).toBe("google unavailable");
    expect(e.cause).toBe(cause);
  });

  it("is() recognises an error from another @attest-toolkit/core copy", () => {
    const foreign = new Error("down");
    Object.defineProperty(foreign, Symbol.for("attest-toolkit.AttestDependencyError"), {
      value: true,
    });
    expect(foreign instanceof AttestDependencyError).toBe(false);
    expect(AttestDependencyError.is(foreign)).toBe(true);
    expect(AttestDependencyError.is(new AttestDependencyError("x"))).toBe(true);
  });

  it("is() is false for a plain Error, null and primitives, and does not throw", () => {
    for (const v of [new Error("x"), null, undefined, 42, "x", {}]) {
      expect(AttestDependencyError.is(v)).toBe(false);
    }
  });

  it("the brand is not enumerable", () => {
    const e = new AttestDependencyError("x");
    const sym = Symbol.for("attest-toolkit.AttestDependencyError");
    expect(Object.getOwnPropertyDescriptor(e, sym)?.enumerable).toBe(false);
  });
});
