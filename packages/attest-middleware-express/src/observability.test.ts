import {
  AttestDependencyError,
  require,
  type AttestServerConfig,
  type Verdict,
} from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attest, createAttestRouter } from "./middleware.js";
import type { AttestVerdictEvent } from "./types.js";

beforeEach(() => vi.stubEnv("ATTEST_ALLOW_MOCK", "1"));
afterEach(() => vi.unstubAllEnvs());

const apple = { appIds: ["TEAM.com.example"] };
const policy = require({ app: "genuine", device: ["strong", "standard"] })
  .onUnverified("deny")
  .onFail("step-up");

const verdict = (o: Partial<Verdict> = {}): Verdict => ({
  trusted: true,
  platform: "ios",
  app: "genuine",
  device: "strong",
  risk: "low",
  reasons: [],
  raw: {},
  ...o,
});

function build(
  o: {
    config?: AttestServerConfig;
    store?: MemoryAttestStore;
    onVerdict?: (e: AttestVerdictEvent) => void;
    onError?: (err: unknown, ctx: unknown) => void;
    appleHooks?: {
      verifyAttestation: ReturnType<typeof vi.fn>;
      verifyAssertion: ReturnType<typeof vi.fn>;
    };
    mount?: string;
  } = {},
) {
  const store = o.store ?? new MemoryAttestStore();
  const onVerdict = vi.fn(o.onVerdict ?? (() => {}));
  const onError = vi.fn(o.onError ?? (() => {}));
  const deps = {
    store,
    config: o.config ?? { mode: "mock" as const, apple, bodyLimitBytes: 50 },
    appleHooks: o.appleHooks ?? { verifyAttestation: vi.fn(), verifyAssertion: vi.fn() },
    onVerdict,
    onError,
  };
  const routes = express.Router();
  routes.use(createAttestRouter(deps));
  routes.post("/transfer", ...attest(deps, { policy }), (_req, res) => {
    res.json({ ok: true });
  });
  const app = express();
  app.use(o.mount ?? "/", routes);
  return { app, store, onVerdict, onError };
}

async function protectedMock(app: express.Express, v: Verdict, prefix = "") {
  const nonce = (await request(app).get(`${prefix}/attest/challenge`)).body.nonce;
  return request(app)
    .post(`${prefix}/transfer`)
    .set("X-Attest-Platform", "ios")
    .set("X-Attest-Nonce", nonce)
    .set("X-Attest-Mock-Verdict", JSON.stringify(v))
    .send("{}");
}

describe("O1 — onVerdict", () => {
  it("emits one verdict event per protected request", async () => {
    const b = build();
    const res = await protectedMock(b.app, verdict());
    expect(res.status).toBe(200);
    expect(b.onVerdict).toHaveBeenCalledTimes(1);
    const ev = b.onVerdict.mock.calls[0]![0];
    expect(ev).toMatchObject({ route: "/transfer", platform: "ios", action: "allow", reasons: [] });
    expect(ev.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("invalid JSON after allow emits no verdict event and answers 400", async () => {
    const b = build();
    const nonce = (await request(b.app).get("/attest/challenge")).body.nonce;
    const res = await request(b.app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Mock-Verdict", JSON.stringify(verdict()))
      .set("Content-Type", "application/json")
      .send("{nope");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "invalid_request", reasons: [] });
    expect(b.onVerdict).not.toHaveBeenCalled();
  });

  it("emits one event for deny and step-up", async () => {
    const b = build();
    await protectedMock(b.app, verdict({ trusted: false, reasons: ["HASH_MISMATCH"] }));
    await protectedMock(b.app, verdict({ device: "basic" }));
    expect(b.onVerdict.mock.calls.map((c) => c[0].action)).toEqual(["deny", "step-up"]);
    expect(b.onVerdict.mock.calls[0]![0].reasons).toEqual(["HASH_MISMATCH"]);
  });

  it("reports platform unverified for a request without proof", async () => {
    const b = build();
    const res = await request(b.app).post("/transfer").send("{}");
    expect(res.status).toBe(403);
    expect(b.onVerdict.mock.calls[0]![0]).toMatchObject({ platform: "unverified", action: "deny" });
  });

  it("emits a deny event for POST /attest with a bad nonce, and allow on 204", async () => {
    const b = build({
      appleHooks: {
        verifyAttestation: vi
          .fn()
          .mockResolvedValue({ publicKey: "pk", environment: "production" }),
        verifyAssertion: vi.fn(),
      },
    });
    const body = { keyId: "kid", attestation: "dGVzdA==" };
    await request(b.app)
      .post("/attest")
      .send({ ...body, nonce: "nope" });
    const nonce = (await request(b.app).get("/attest/challenge?purpose=attest")).body.nonce;
    const ok = await request(b.app)
      .post("/attest")
      .send({ ...body, nonce });
    expect(ok.status).toBe(204);
    expect(b.onVerdict.mock.calls.map((c) => c[0])).toEqual([
      expect.objectContaining({
        route: "/attest",
        platform: "ios",
        action: "deny",
        reasons: ["NONCE_UNKNOWN"],
      }),
      expect.objectContaining({
        route: "/attest",
        platform: "ios",
        action: "allow",
        reasons: [],
        keyId: "kid",
      }),
    ]);
  });

  it("respects the mount path in route", async () => {
    const b = build({ mount: "/api" });
    await protectedMock(b.app, verdict(), "/api");
    expect(b.onVerdict.mock.calls[0]![0].route).toBe("/api/transfer");
  });

  it("does not emit for 503 or 413", async () => {
    const store = new MemoryAttestStore();
    const b = build({ store });
    const nonce = (await request(b.app).get("/attest/challenge")).body.nonce;
    const big = await request(b.app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .send("x".repeat(100));
    expect(big.status).toBe(413);
    store.consumeNonce = () => Promise.reject(new Error("redis down"));
    const down = await protectedMock(b.app, verdict());
    expect(down.status).toBe(503);
    expect(b.onVerdict).not.toHaveBeenCalled();
  });
});

describe("O1 — onError causes", () => {
  it("reports a store failure as dependency_failed", async () => {
    const store = new MemoryAttestStore();
    store.putNonce = () => Promise.reject(new Error("redis down"));
    const b = build({ store });
    const res = await request(b.app).get("/attest/challenge");
    expect(res.status).toBe(503);
    expect(b.onError).toHaveBeenCalledTimes(1);
    expect(b.onError.mock.calls[0]![1]).toEqual({ stage: "challenge", cause: "dependency_failed" });
  });

  it("reports a throwing verifyAssertion as proof_rejected, once", async () => {
    const thrown = new Error("cbor broke");
    const store = new MemoryAttestStore();
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });
    const b = build({
      store,
      config: { mode: "real", apple },
      appleHooks: {
        verifyAttestation: vi.fn(),
        verifyAssertion: vi.fn().mockRejectedValue(thrown),
      },
    });
    const nonce = (await request(b.app).get("/attest/challenge")).body.nonce;
    const res = await request(b.app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "kid")
      .set("X-Attest-Assertion", "dGVzdA==")
      .send("{}");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "attest_denied", reasons: ["SIGNATURE_INVALID"] });
    expect(b.onError).toHaveBeenCalledTimes(1);
    expect(b.onError).toHaveBeenCalledWith(thrown, { stage: "verify", cause: "proof_rejected" });
  });

  it("reports a throwing verifyAttestation as proof_rejected at register", async () => {
    const thrown = new Error("bad attestation");
    const b = build({
      appleHooks: {
        verifyAttestation: vi.fn().mockRejectedValue(thrown),
        verifyAssertion: vi.fn(),
      },
    });
    const nonce = (await request(b.app).get("/attest/challenge?purpose=attest")).body.nonce;
    const res = await request(b.app)
      .post("/attest")
      .send({ keyId: "kid", attestation: "dGVzdA==", nonce });
    expect(res.status).toBe(403);
    expect(b.onError).toHaveBeenCalledWith(thrown, { stage: "register", cause: "proof_rejected" });
  });

  it("a dependency error in a verifier hook gives 503 with cause dependency_failed", async () => {
    const dep = new AttestDependencyError("google down");
    const store = new MemoryAttestStore();
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });
    const b = build({
      store,
      config: { mode: "real", apple },
      appleHooks: { verifyAttestation: vi.fn(), verifyAssertion: vi.fn().mockRejectedValue(dep) },
    });
    const nonce = (await request(b.app).get("/attest/challenge")).body.nonce;
    const res = await request(b.app)
      .post("/transfer")
      .set("X-Attest-Platform", "ios")
      .set("X-Attest-Nonce", nonce)
      .set("X-Attest-Key-Id", "kid")
      .set("X-Attest-Assertion", "dGVzdA==")
      .send("{}");
    expect(res.status).toBe(503);
    expect(b.onError).toHaveBeenCalledTimes(1);
    expect(b.onError).toHaveBeenCalledWith(dep, { stage: "verify", cause: "dependency_failed" });
  });

  it("a dependency error in verifyAttestation gives 503 at register", async () => {
    const dep = new AttestDependencyError("down");
    const b = build({
      appleHooks: { verifyAttestation: vi.fn().mockRejectedValue(dep), verifyAssertion: vi.fn() },
    });
    const nonce = (await request(b.app).get("/attest/challenge?purpose=attest")).body.nonce;
    const res = await request(b.app)
      .post("/attest")
      .send({ keyId: "kid", attestation: "dGVzdA==", nonce });
    expect(res.status).toBe(503);
    expect(b.onError).toHaveBeenCalledWith(dep, { stage: "register", cause: "dependency_failed" });
  });

  it.each(["sync", "async"])(
    "a %s-throwing onVerdict does not change the response",
    async (kind) => {
      const b = build({
        // The async variant deliberately returns a Promise to prove a rejecting hook is contained.
        /* eslint-disable @typescript-eslint/no-misused-promises */
        onVerdict:
          kind === "sync"
            ? () => {
                throw new Error("boom");
              }
            : async () => {
                throw new Error("boom");
              },
        /* eslint-enable @typescript-eslint/no-misused-promises */
      });
      const res = await protectedMock(b.app, verdict());
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    },
  );

  it("a throwing onError does not change the response", async () => {
    const store = new MemoryAttestStore();
    store.putNonce = () => Promise.reject(new Error("redis down"));
    const b = build({
      store,
      onError: () => {
        throw new Error("boom");
      },
    });
    const res = await request(b.app).get("/attest/challenge");
    expect(res.status).toBe(503);
  });

  it("response bodies never contain the cause", async () => {
    const store = new MemoryAttestStore();
    store.putNonce = () => Promise.reject(new Error("redis down"));
    const b = build({ store });
    const res = await request(b.app).get("/attest/challenge");
    expect(JSON.stringify(res.body)).not.toMatch(/dependency_failed|redis down|proof_rejected/);
    expect(res.body).toEqual({ error: "attest_unavailable", reasons: [] });
  });
});
