import { ATTEST_HEADERS, concatClientHashPayload, require } from "@attest-toolkit/core";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { attest } from "./middleware.js";
import { resolveAttestSetup } from "./setup.js";
import { verifyAttestedRequest } from "./verify.js";

describe("verifyAttestedRequest", () => {
  it("returns KEY_UNKNOWN when advanceCounter finds no key", async () => {
    const store = new MemoryAttestStore();
    const nonce = "nonce-1";
    await store.putNonce(nonce, 300, "assert");
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });

    vi.spyOn(store, "advanceCounter").mockResolvedValue(false);

    const { verdict } = await verifyAttestedRequest(
      {
        store,
        ...resolveAttestSetup({
          store,
          config: {
            mode: "real",
            nonceTtlSec: 300,
            apple: { appIds: ["TEAM.com.example"] },
          },
          appleHooks: {
            verifyAttestation: vi.fn(),
            verifyAssertion: vi.fn().mockResolvedValue({ signCount: 1 }),
          },
        }),
      },
      {
        method: "POST",
        path: "/transfer",
        headers: {
          [ATTEST_HEADERS.platform]: "ios",
          [ATTEST_HEADERS.nonce]: nonce,
          [ATTEST_HEADERS.keyId]: "kid",
          [ATTEST_HEADERS.assertion]: Buffer.from("assertion").toString("base64"),
        },
        bodyBytes: new TextEncoder().encode("{}"),
      },
    );

    expect(verdict.trusted).toBe(false);
    expect(verdict.reasons).toEqual(["KEY_UNKNOWN"]);
  });

  it("ignores X-Attest-Mock-Verdict in real mode", async () => {
    const store = new MemoryAttestStore();
    await store.putNonce("n-real", 300, "assert");
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });

    const { verdict } = await verifyAttestedRequest(
      {
        store,
        ...resolveAttestSetup({
          store,
          config: {
            mode: "real",
            nonceTtlSec: 300,
            apple: { appIds: ["TEAM.com.example"] },
          },
          appleHooks: {
            verifyAttestation: vi.fn(),
            verifyAssertion: vi.fn().mockRejectedValue(new Error("bad")),
          },
        }),
      },
      {
        method: "POST",
        path: "/transfer",
        headers: {
          [ATTEST_HEADERS.platform]: "ios",
          [ATTEST_HEADERS.nonce]: "n-real",
          [ATTEST_HEADERS.keyId]: "kid",
          [ATTEST_HEADERS.assertion]: Buffer.from("x").toString("base64"),
          [ATTEST_HEADERS.mockVerdict]: JSON.stringify({
            trusted: true,
            platform: "ios",
            app: "genuine",
            device: "strong",
            risk: "low",
            reasons: [],
            raw: {},
          }),
        },
        bodyBytes: new TextEncoder().encode("{}"),
      },
    );

    expect(verdict.trusted).toBe(false);
    expect(verdict.reasons).toContain("SIGNATURE_INVALID");
  });

  it("passes canonical client data (not its hash) to verifyAssertion", async () => {
    const store = new MemoryAttestStore();
    const nonce = "nonce-contract";
    await store.putNonce(nonce, 300, "assert");
    await store.saveKey("kid", {
      publicKey: "pk",
      counter: 0,
      environment: "production",
      createdAt: 0,
    });
    const appleHooks = {
      verifyAttestation: vi.fn(),
      verifyAssertion: vi.fn().mockResolvedValue({ signCount: 1 }),
    };
    const deps = {
      store,
      config: {
        mode: "real" as const,
        nonceTtlSec: 300,
        apple: { appIds: ["TEAM.com.example"] },
      },
      appleHooks,
    };
    const policy = require({ app: "genuine" }).onUnverified("deny").onFail("deny").build();
    const router = express.Router();
    router.post("/transfer", ...attest(deps, { policy }), (_req, res) => res.json({ ok: true }));
    const app = express();
    app.use("/api", router);

    const res = await request(app)
      .post("/api/transfer?amount=5")
      .set(ATTEST_HEADERS.platform, "ios")
      .set(ATTEST_HEADERS.nonce, nonce)
      .set(ATTEST_HEADERS.keyId, "kid")
      .set(ATTEST_HEADERS.assertion, Buffer.from("a").toString("base64"))
      .set("Content-Type", "application/json")
      .send('{"a":1}');

    expect(res.status).toBe(200);
    expect(appleHooks.verifyAssertion.mock.lastCall?.[0].payload).toEqual(
      concatClientHashPayload(
        "POST",
        "/api/transfer?amount=5",
        nonce,
        new TextEncoder().encode('{"a":1}'),
      ),
    );
  });
});

describe("I9 - Android token shape", () => {
  const google = { packageName: "com.example", cloudProjectNumber: "1" };
  const seg = "abc_-DEF123";
  const valid = [seg, seg, seg, seg, seg].join(".");

  async function run(token: string) {
    const store = new MemoryAttestStore();
    await store.putNonce("n1", 300, "assert");
    const decodeToken = vi.fn().mockRejectedValue(new Error("decoded"));
    const { verdict } = await verifyAttestedRequest(
      {
        store,
        ...resolveAttestSetup({
          store,
          config: { mode: "real", nonceTtlSec: 300, google },
          googleHooks: { decodeToken },
        }),
      },
      {
        method: "POST",
        path: "/t",
        headers: {
          [ATTEST_HEADERS.platform]: "android",
          [ATTEST_HEADERS.nonce]: "n1",
          [ATTEST_HEADERS.token]: token,
        },
        bodyBytes: new Uint8Array(),
      },
    );
    return { verdict, decodeToken };
  }

  it("a malformed Android token never calls decodeToken", async () => {
    const bad = [
      "a.b.c",
      `${seg}.${seg}.${seg}.${seg}.${seg}+`,
      `${"a".repeat(16385 - 4)}....`,
      "a".repeat(16385),
    ];
    expect(bad[2]).toHaveLength(16385);
    for (const token of bad) {
      const { verdict, decodeToken } = await run(token);
      expect(verdict.reasons).toEqual(["SIGNATURE_INVALID"]);
      expect(decodeToken).not.toHaveBeenCalled();
    }
  });

  it("a five-segment base64url token reaches decodeToken", async () => {
    const { decodeToken } = await run(valid);
    expect(decodeToken).toHaveBeenCalledOnce();
  });
});
