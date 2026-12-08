import { require, type AttestServerConfig } from "attest-core";
import { MemoryAttestStore } from "attest-store-memory";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attest, attestMiddleware, createAttestRouter } from "./middleware.js";

const policy = require({ app: "genuine" }).onUnverified("deny").onFail("deny");

const real: AttestServerConfig = {
  mode: "real",
  nonceTtlSec: 300,
  allowDevelopmentEnvironment: false,
};
const mock: AttestServerConfig = { ...real, mode: "mock" };

function deps(config: AttestServerConfig) {
  return { store: new MemoryAttestStore(), config };
}

describe("S9 — guardrails on every entry point", () => {
  const savedNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env.NODE_ENV = savedNodeEnv;
    vi.restoreAllMocks();
  });

  it("createAttestRouter throws for apple.allowDevelopmentEnvironment in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() =>
      createAttestRouter(
        deps({ ...real, apple: { appIds: ["T.b"], allowDevelopmentEnvironment: true } }),
      ),
    ).toThrow(/apple\.allowDevelopmentEnvironment/);
  });

  it("createAttestRouter throws when NODE_ENV is unset and mode is mock", () => {
    vi.stubEnv("ATTEST_ALLOW_MOCK", "1");
    delete process.env.NODE_ENV;
    expect(() => createAttestRouter(deps(mock))).toThrow(/mode=mock/);
  });

  it("createAttestRouter throws when NODE_ENV=Production and debug is on", () => {
    vi.stubEnv("NODE_ENV", "Production");
    expect(() => createAttestRouter(deps({ ...real, debug: true }))).toThrow(/debug/);
  });

  it("attest() throws without the router (mock in production)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ATTEST_ALLOW_MOCK", "1");
    expect(() => attest(deps(mock), { policy })).toThrow(/mode=mock/);
  });

  it("attestMiddleware() throws on its own (mock in production)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ATTEST_ALLOW_MOCK", "1");
    expect(() => attestMiddleware(deps(mock), { policy })).toThrow(/mode=mock/);
  });

  it("mock without ATTEST_ALLOW_MOCK throws in test env", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("ATTEST_ALLOW_MOCK", "");
    expect(() => createAttestRouter(deps(mock))).toThrow(/ATTEST_ALLOW_MOCK/);
  });

  it("allows a clean real config in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => createAttestRouter(deps(real))).not.toThrow();
    expect(() => attest(deps(real), { policy })).not.toThrow();
  });
});

describe("S9 — mock-mode warning", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("ATTEST_ALLOW_MOCK", "1");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("warns once per process across router + two attest() chains", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = await import("./middleware.js");
    const d = deps(mock);
    m.createAttestRouter(d);
    m.attest(d, { policy });
    m.attest(d, { policy });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/mock mode is ON/);
  });

  it("does not warn in real mode", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const m = await import("./middleware.js");
    m.createAttestRouter(deps(real));
    expect(warn).not.toHaveBeenCalled();
  });
});
