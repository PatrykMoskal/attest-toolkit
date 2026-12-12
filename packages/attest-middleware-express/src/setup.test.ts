import { require, type AttestServerConfig } from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attest, attestMiddleware, createAttestRouter } from "./middleware.js";
import { resolveAttestSetup } from "./setup.js";

const policy = require({ app: "genuine" }).onUnverified("deny").onFail("deny");

const apple = { appIds: ["T.com.b"] };
const appleHooks = { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() };
const googleHooks = { decodeToken: vi.fn() };

const real: AttestServerConfig = { mode: "real", apple };
const mock: AttestServerConfig = { mode: "mock", apple };

function deps(config: AttestServerConfig, extra: Record<string, unknown> = { appleHooks }) {
  return { store: new MemoryAttestStore(), config, ...extra };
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
        deps({ mode: "real", apple: { ...apple, allowDevelopmentEnvironment: true } }),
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

describe("S10 — config and verifiers at startup", () => {
  it.each([
    ["createAttestRouter", (d: ReturnType<typeof deps>) => createAttestRouter(d)],
    ["attest()", (d: ReturnType<typeof deps>) => attest(d, { policy })],
    ["attestMiddleware()", (d: ReturnType<typeof deps>) => attestMiddleware(d, { policy })],
  ])("%s: real mode without any verifier throws", (_name, build) => {
    expect(() => build(deps(real, {}))).toThrow(/needs at least one platform verifier/);
  });

  it("real mode with only an Android verifier starts", () => {
    const config: AttestServerConfig = {
      mode: "real",
      google: { packageName: "com.b", cloudProjectNumber: "123" },
    };
    expect(() => createAttestRouter(deps(config, { googleHooks }))).not.toThrow();
  });

  it("appleHooks without config.apple throws", () => {
    expect(() =>
      createAttestRouter(
        deps(
          { mode: "real", google: { packageName: "com.b", cloudProjectNumber: "1" } },
          {
            appleHooks,
            googleHooks,
          },
        ),
      ),
    ).toThrow(/appleHooks needs config\.apple/);
  });

  it("googleHooks without config.google throws", () => {
    expect(() => createAttestRouter(deps(real, { appleHooks, googleHooks }))).toThrow(
      /googleHooks needs config\.google/,
    );
  });

  it("a phase-1 config with top-level allowDevelopmentEnvironment throws naming it", () => {
    expect(() =>
      createAttestRouter(deps({ ...real, allowDevelopmentEnvironment: true } as never)),
    ).toThrow(/attest: invalid config.*allowDevelopmentEnvironment/);
  });

  it("googleConfig in deps is rejected", () => {
    expect(() =>
      createAttestRouter(
        deps(real, { appleHooks, googleConfig: { packageName: "a", cloudProjectNumber: "1" } }),
      ),
    ).toThrow(/googleConfig/);
  });

  it("an empty teamId throws", () => {
    expect(() =>
      createAttestRouter(deps({ mode: "real", apple: { teamId: "", bundleId: "com.b" } })),
    ).toThrow(/teamId/);
  });

  describe("config.bodyLimitBytes", () => {
    beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
    afterEach(() => vi.unstubAllEnvs());

    it("applies when attest() has no override", async () => {
      const d = deps({ mode: "mock", apple, bodyLimitBytes: 10 });
      const app = express();
      app.post("/t", ...attest(d, { policy }), (_req, res) => {
        res.json({ ok: true });
      });
      const res = await request(app)
        .post("/t")
        .set("X-Attest-Platform", "ios")
        .send("x".repeat(100));
      expect(res.status).toBe(413);
    });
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

describe("A7 - google.maxTokenAgeSec reaches the verifier config", () => {
  const google = { packageName: "com.b", cloudProjectNumber: "1" };
  it("defaults to 60", () => {
    const setup = resolveAttestSetup(deps({ mode: "real", google }, { googleHooks }));
    expect(setup.google?.config.maxTokenAgeSec).toBe(60);
  });
  it("passes a configured value through", () => {
    const setup = resolveAttestSetup(
      deps({ mode: "real", google: { ...google, maxTokenAgeSec: 30 } }, { googleHooks }),
    );
    expect(setup.google?.config.maxTokenAgeSec).toBe(30);
  });
});

describe("M1 - package name consistency", () => {
  const google = { packageName: "com.b", cloudProjectNumber: "1" };
  it("resolveAttestSetup throws when googleHooks.packageName differs from config.google.packageName", () => {
    expect(() =>
      resolveAttestSetup(
        deps(
          { mode: "real", google },
          { googleHooks: { decodeToken: vi.fn(), packageName: "com.other" } },
        ),
      ),
    ).toThrow(/packageName/);
  });
  it("accepts a matching packageName", () => {
    expect(() =>
      resolveAttestSetup(
        deps(
          { mode: "real", google },
          { googleHooks: { decodeToken: vi.fn(), packageName: "com.b" } },
        ),
      ),
    ).not.toThrow();
  });
});
