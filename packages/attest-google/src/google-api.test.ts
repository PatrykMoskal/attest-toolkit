import { AttestDependencyError } from "@attest-toolkit/core";
import { auth, playintegrity } from "@googleapis/playintegrity";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGoogleApiDecodeHooks,
  createGoogleApiDecodeHooksWithImporter,
  type PlayIntegrityClientLike,
} from "./google-api.js";
import type { PlayIntegrityPayload } from "./verifier.js";

const payload: PlayIntegrityPayload = { requestDetails: { nonce: "n" } };

function clientWith(
  decode: PlayIntegrityClientLike["v1"]["decodeIntegrityToken"],
): PlayIntegrityClientLike {
  return { v1: { decodeIntegrityToken: decode } };
}

function httpError(status: number, shape: "response" | "status" | "code" = "response") {
  const e = new Error(`HTTP ${status}`) as unknown as Record<string, unknown>;
  e.config = { url: "https://playintegrity.googleapis.com/v1/com.example:decodeIntegrityToken" };
  if (shape === "response") e.response = { status };
  if (shape === "status") e.status = status;
  if (shape === "code") e.code = String(status);
  return e as unknown as Error;
}

afterEach(() => vi.useRealTimers());

describe("M1 hooks expose packageName", () => {
  it("returns the configured packageName on the hooks", () => {
    const hooks = createGoogleApiDecodeHooks({
      packageName: "com.example.bank",
      client: clientWith(() => Promise.resolve({ data: {} })),
    });
    expect(hooks.packageName).toBe("com.example.bank");
  });
});

describe("A8 createGoogleApiDecodeHooks", () => {
  it.each([0, -1, NaN, Infinity, 1.5, 2147483648])(
    "timeoutMs %s throws TypeError at creation",
    (timeoutMs) => {
      expect(() =>
        createGoogleApiDecodeHooks({
          packageName: "com.example.bank",
          client: clientWith(() => Promise.resolve({ data: {} })),
          timeoutMs,
        }),
      ).toThrow(
        new TypeError("@attest-toolkit/google: timeoutMs must be a positive finite integer"),
      );
    },
  );

  it("timeoutMs 2147483647 is accepted", () => {
    expect(() =>
      createGoogleApiDecodeHooks({
        packageName: "com.example.bank",
        client: clientWith(() => Promise.resolve({ data: {} })),
        timeoutMs: 2147483647,
      }),
    ).not.toThrow();
  });

  it("returns tokenPayloadExternal from the client", async () => {
    const decode = vi.fn().mockResolvedValue({ data: { tokenPayloadExternal: payload } });
    const hooks = createGoogleApiDecodeHooks({
      packageName: "com.example.bank",
      client: clientWith(decode),
    });
    await expect(hooks.decodeToken("tok")).resolves.toBe(payload);
    expect(decode).toHaveBeenCalledWith(
      { packageName: "com.example.bank", requestBody: { integrityToken: "tok" } },
      { timeout: 5000, signal: expect.any(AbortSignal) },
    );
  });

  it("passes a custom timeoutMs to the client", async () => {
    const decode = vi.fn().mockResolvedValue({ data: { tokenPayloadExternal: payload } });
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      timeoutMs: 1234,
      client: clientWith(decode),
    });
    await hooks.decodeToken("t");
    expect(decode.mock.calls[0]![1]).toEqual({ timeout: 1234, signal: expect.any(AbortSignal) });
  });

  it.each(["response", "status", "code"] as const)(
    "an HTTP 400 (%s) is a plain Error, not a dependency error",
    async (shape) => {
      const hooks = createGoogleApiDecodeHooks({
        packageName: "p",
        client: clientWith(() => Promise.reject(httpError(400, shape))),
      });
      const err = await hooks.decodeToken("t").catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(AttestDependencyError);
    },
  );

  it("a 400 without config.url (injected client) is a plain Error", async () => {
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith(() =>
        Promise.reject(Object.assign(new Error("x"), { response: { status: 400 } })),
      ),
    });
    const err = await hooks.decodeToken("t").catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(AttestDependencyError);
  });

  it.each([
    [
      "token endpoint url",
      { response: { status: 400 }, config: { url: "https://oauth2.googleapis.com/token" } },
    ],
    [
      "invalid_grant body",
      {
        response: { status: 400, data: { error: "invalid_grant" } },
        config: { url: "https://oauth2.googleapis.com/token" },
      },
    ],
    [
      "invalid_client body, no url",
      { response: { status: 400, data: { error: "invalid_client" } } },
    ],
    [
      "unauthorized_client body",
      { response: { status: 400, data: { error: "unauthorized_client" } } },
    ],
  ])("a 400 from OAuth credentials (%s) is a dependency error", async (_n, shape) => {
    const e = Object.assign(new Error("oauth"), shape, { status: 400, code: "400" });
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith(() => Promise.reject(e)),
    });
    await expect(hooks.decodeToken("t")).rejects.toBeInstanceOf(AttestDependencyError);
  });

  it("a response without tokenPayloadExternal is a plain Error", async () => {
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith(() => Promise.resolve({ data: {} })),
    });
    const err = await hooks.decodeToken("t").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(AttestDependencyError);
  });

  it.each([401, 403, 404, 429, 500, 503])(
    "HTTP %i throws AttestDependencyError",
    async (status) => {
      const hooks = createGoogleApiDecodeHooks({
        packageName: "p",
        client: clientWith(() => Promise.reject(httpError(status))),
      });
      await expect(hooks.decodeToken("t")).rejects.toBeInstanceOf(AttestDependencyError);
    },
  );

  it.each(["ECONNRESET", "ETIMEDOUT", "ENOTFOUND"])(
    "network error %s throws AttestDependencyError",
    async (code) => {
      const e = Object.assign(new Error("net"), { code });
      const hooks = createGoogleApiDecodeHooks({
        packageName: "p",
        client: clientWith(() => Promise.reject(e)),
      });
      const err = await hooks.decodeToken("t").catch((x: unknown) => x);
      expect(err).toBeInstanceOf(AttestDependencyError);
      expect((err as Error).cause).toBe(e);
    },
  );

  it("an unknown error shape throws AttestDependencyError", async () => {
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith(() => Promise.reject("weird")),
    });
    await expect(hooks.decodeToken("t")).rejects.toBeInstanceOf(AttestDependencyError);
  });

  it("a hung client is bounded by timeoutMs and gives AttestDependencyError", async () => {
    vi.useFakeTimers();
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      timeoutMs: 50,
      client: clientWith(() => new Promise(() => {})),
    });
    const result = hooks.decodeToken("t").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60);
    expect(await result).toBeInstanceOf(AttestDependencyError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the decode request when the deadline expires", async () => {
    vi.useFakeTimers();
    let seenSignal: AbortSignal | undefined;
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      timeoutMs: 50,
      client: clientWith((_p, o) => {
        seenSignal = o.signal;
        return new Promise(() => {});
      }),
    });
    const result = hooks.decodeToken("t").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(50);
    expect(await result).toBeInstanceOf(AttestDependencyError);
    expect(seenSignal?.aborted).toBe(true);
  });

  it("a decode that completes in time is not aborted", async () => {
    let seenSignal: AbortSignal | undefined;
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith((_p, o) => {
        seenSignal = o.signal;
        return Promise.resolve({ data: { tokenPayloadExternal: payload } });
      }),
    });
    await expect(hooks.decodeToken("t")).resolves.toBe(payload);
    expect(seenSignal?.aborted).toBe(false);
  });

  it("a client that rejects with AbortError after the deadline still gives the timeout AttestDependencyError", async () => {
    vi.useFakeTimers();
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      timeoutMs: 50,
      client: clientWith(
        (_p, o) =>
          new Promise((_, reject) => {
            o.signal.addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          }),
      ),
    });
    const result = hooks.decodeToken("t").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(50);
    const err = await result;
    expect(err).toBeInstanceOf(AttestDependencyError);
    expect((err as Error).message).toMatch(/timed out after 50 ms/);
  });

  it("clears the timer after a fast success", async () => {
    vi.useFakeTimers();
    const hooks = createGoogleApiDecodeHooks({
      packageName: "p",
      client: clientWith(() => Promise.resolve({ data: { tokenPayloadExternal: payload } })),
    });
    await hooks.decodeToken("t");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a missing @googleapis/playintegrity throws AttestDependencyError naming the package", async () => {
    const hooks = createGoogleApiDecodeHooksWithImporter(
      { credentials: { client_email: "a@b", private_key: "k" }, packageName: "p" },
      () => Promise.reject(new Error("Cannot find package")),
    );
    const err = await hooks.decodeToken("t").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AttestDependencyError);
    expect((err as Error).message).toContain("@googleapis/playintegrity");
  });

  it("builds the client from the imported package with the Play Integrity scope", async () => {
    const decode = vi.fn().mockResolvedValue({ data: { tokenPayloadExternal: payload } });
    const JWT = vi.fn();
    const playintegrity = vi.fn().mockReturnValue(clientWith(decode));
    const importer = vi.fn().mockResolvedValue({ auth: { JWT }, playintegrity });
    const creds = { client_email: "a@b", private_key: "k", private_key_id: "i" };
    const hooks = createGoogleApiDecodeHooksWithImporter(
      { credentials: JSON.stringify(creds), packageName: "p" },
      importer,
    );
    await hooks.decodeToken("t");
    await hooks.decodeToken("t2");
    expect(importer).toHaveBeenCalledTimes(1);
    expect(JWT).toHaveBeenCalledWith({
      email: "a@b",
      key: "k",
      keyId: "i",
      scopes: ["https://www.googleapis.com/auth/playintegrity"],
    });
    expect(playintegrity).toHaveBeenCalledWith(expect.objectContaining({ version: "v1" }));
  });

  it("real-mode client construction emits no deprecation warning", async () => {
    const emit = vi.spyOn(process, "emitWarning");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const hooks = createGoogleApiDecodeHooksWithImporter(
      {
        credentials: {
          type: "service_account",
          client_email: "a@b.iam.gserviceaccount.com",
          private_key: "x",
        },
        packageName: "p",
      },
      () => import("@googleapis/playintegrity"),
    );
    // The client is built before any request; the dummy key fails at signing, before any network.
    await hooks.decodeToken("t").catch(() => undefined);
    await new Promise((r) => setTimeout(r, 0));
    expect(emit).not.toHaveBeenCalled();
    expect(warn.mock.calls).toEqual([]);
    emit.mockRestore();
    warn.mockRestore();
  });

  it("neither credentials nor client throws TypeError at creation", () => {
    expect(() => createGoogleApiDecodeHooks({ packageName: "p" })).toThrow(
      new TypeError("@attest-toolkit/google: pass exactly one of credentials or client"),
    );
  });

  it("both credentials and client throws TypeError at creation", () => {
    expect(() =>
      createGoogleApiDecodeHooks({
        credentials: { client_email: "a@b", private_key: "k" },
        client: clientWith(() => Promise.resolve({ data: {} })),
        packageName: "p",
      }),
    ).toThrow(new TypeError("@attest-toolkit/google: pass exactly one of credentials or client"));
  });

  it("a client alone works and runs no credential checks", async () => {
    const hooks = createGoogleApiDecodeHooks({
      client: clientWith(() => Promise.resolve({ data: { tokenPayloadExternal: payload } })),
      packageName: "p",
    });
    await expect(hooks.decodeToken("t")).resolves.toEqual(payload);
  });

  it("passes universe_domain and quota_project_id to the JWT when non-empty strings", async () => {
    const decode = vi.fn().mockResolvedValue({ data: { tokenPayloadExternal: payload } });
    const JWT = vi.fn();
    const importer = vi
      .fn()
      .mockResolvedValue({ auth: { JWT }, playintegrity: () => clientWith(decode) });
    const hooks = createGoogleApiDecodeHooksWithImporter(
      {
        credentials: {
          client_email: "a@b",
          private_key: "k",
          universe_domain: "example.com",
          quota_project_id: "proj",
        },
        packageName: "p",
      },
      importer,
    );
    await hooks.decodeToken("t");
    expect(JWT).toHaveBeenCalledWith(
      expect.objectContaining({ universeDomain: "example.com", quotaProjectId: "proj" }),
    );
  });

  it("omits universeDomain and quotaProjectId when absent or empty", async () => {
    const decode = vi.fn().mockResolvedValue({ data: { tokenPayloadExternal: payload } });
    const JWT = vi.fn();
    const importer = vi
      .fn()
      .mockResolvedValue({ auth: { JWT }, playintegrity: () => clientWith(decode) });
    const hooks = createGoogleApiDecodeHooksWithImporter(
      {
        credentials: {
          client_email: "a@b",
          private_key: "k",
          universe_domain: "",
          quota_project_id: 5,
        },
        packageName: "p",
      },
      importer,
    );
    await hooks.decodeToken("t");
    const opts = JWT.mock.calls[0]?.[0] as Record<string, unknown>;
    expect("universeDomain" in opts).toBe(false);
    expect("quotaProjectId" in opts).toBe(false);
  });

  it.each([
    ["empty object", {}],
    ["external_account", { type: "external_account", audience: "x" }],
    ["authorized_user", { type: "authorized_user", client_id: "x", refresh_token: "r" }],
    ["missing private_key", { client_email: "a@b" }],
    ["empty client_email", { client_email: "", private_key: "k" }],
    ["non-string private_key", { client_email: "a@b", private_key: 1 }],
    ["wrong type", { type: "user", client_email: "a@b", private_key: "k" }],
  ])("credentials %s without a client throw TypeError at creation", (_n, credentials) => {
    expect(() => createGoogleApiDecodeHooks({ credentials, packageName: "p" })).toThrow(
      new TypeError(
        "@attest-toolkit/google: credentials must be a service-account key (client_email and private_key strings)",
      ),
    );
  });

  it('accepts type "service_account" credentials', () => {
    expect(() =>
      createGoogleApiDecodeHooks({
        credentials: { type: "service_account", client_email: "a@b", private_key: "k" },
        packageName: "p",
      }),
    ).not.toThrow();
  });

  it("invalid credentials JSON fails fast at creation", () => {
    expect(() => createGoogleApiDecodeHooks({ credentials: "{nope", packageName: "p" })).toThrow(
      TypeError,
    );
  });

  it("the real client accepts the adapter's call and has every payload field we read (type-level)", () => {
    // Never called: no network and no credentials. `pnpm typecheck` is the real assertion.
    // Not a plain assignment to PlayIntegrityClientLike: that matches the first (streaming)
    // overload, and googleapis types fields as `T | null`, which the verifier already treats
    // like a missing field (it reads every field through ?., ?? or typeof).
    const _call = () =>
      playintegrity({ version: "v1", auth: new auth.GoogleAuth({}) }).v1.decodeIntegrityToken(
        { packageName: "p", requestBody: { integrityToken: "t" } },
        { timeout: 1, signal: new AbortController().signal },
      );
    type RealPayload = NonNullable<
      Awaited<ReturnType<typeof _call>>["data"]["tokenPayloadExternal"]
    >;
    type Missing = Exclude<keyof PlayIntegrityPayload, keyof RealPayload>;
    const noMissingFields: [Missing] extends [never] ? true : Missing = true;
    expect(noMissingFields).toBe(true);
  });
});
