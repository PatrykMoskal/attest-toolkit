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
});
