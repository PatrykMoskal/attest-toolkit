import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  configure: vi.fn(),
  isSupported: vi.fn(),
  attest: vi.fn(),
  resetKey: vi.fn(),
  signRequest: vi.fn(),
}));

vi.mock("./NativeAttest", () => ({ getAttestModule: () => native }));

import { bodyToBase64 } from "./base64";
import { AttestClient, AttestError, type AttestMockVerdict } from "./index";
import { mockVerdictHeader } from "./mockVerdict";

const BASE = "https://api.example.com/v1";
const vectors = JSON.parse(
  readFileSync(new URL("../../../test-vectors/hashing.json", import.meta.url), "utf8"),
) as { vectors: { id: string; path: string }[] };
const k8 = vectors.vectors.find((v) => v.id === "encoded-path-query")!;

const fetchMock = vi.fn();
const b64ToBytes = (b: string) => Uint8Array.from(Buffer.from(b, "base64"));
const unknownKey = () =>
  new Response(JSON.stringify({ error: "attest_key_unknown", reasons: ["KEY_UNKNOWN"] }), {
    status: 401,
  });

beforeEach(async () => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(() => Promise.resolve(new Response("ok")));
  for (const f of Object.values(native)) f.mockReset();
  native.configure.mockResolvedValue(undefined);
  native.attest.mockResolvedValue(undefined);
  native.resetKey.mockResolvedValue(undefined);
  native.signRequest.mockResolvedValue({ "x-attest-test": "1" });
  await AttestClient.configure({ baseUrl: BASE, mode: "mock" });
});
const realAny: unknown = (AbortSignal as { any?: unknown }).any;
afterEach(() => {
  vi.unstubAllGlobals();
  (AbortSignal as { any?: unknown }).any = realAny;
});

const signedPaths = () => native.signRequest.mock.calls.map((c) => (c[0] as { path: string }).path);

describe("attestFetch", () => {
  it("signs and sends the same bytes", async () => {
    await AttestClient.attestFetch("/pay", { method: "POST", body: '{"a":"é"}' });
    const signed = b64ToBytes((native.signRequest.mock.calls[0]![0] as { body: string }).body);
    const sent = (fetchMock.mock.calls[0]![1] as { body: Uint8Array }).body;
    expect(sent).toBeInstanceOf(Uint8Array);
    expect(Array.from(sent)).toEqual(Array.from(signed));
    expect(Array.from(sent)).toEqual(Array.from(new TextEncoder().encode('{"a":"é"}')));
  });

  it("bodyToBase64 encodes UTF-8 bytes", () => {
    expect(bodyToBase64("é")).toBe("w6k=");
    expect(bodyToBase64(new Uint8Array([0, 1, 2]))).toBe("AAEC");
  });

  it("PATH is pathname + search, percent-encoded (K8 vector)", async () => {
    await AttestClient.attestFetch("/pay/café x?to=a%2Fb&n=1", { method: "POST", body: "{}" });
    expect(signedPaths()[0]).toBe("/v1" + k8.path);
    expect(fetchMock.mock.calls[0]![0]).toBe(BASE + k8.path);
  });

  it.each(["GET", "HEAD"])("%s signs empty bytes and sends no body", async (method) => {
    await AttestClient.attestFetch("/p", { method });
    await AttestClient.attestFetch("/p", { method: method.toLowerCase(), body: "" });
    for (const call of native.signRequest.mock.calls) {
      expect((call[0] as { body: string }).body).toBe("");
    }
    for (const call of fetchMock.mock.calls) {
      expect("body" in (call[1] as object)).toBe(false);
    }
  });

  it("GET with a non-empty body rejects E_UNSUPPORTED and sends nothing", async () => {
    await expect(AttestClient.attestFetch("/p", { body: "x" })).rejects.toMatchObject({
      code: "E_UNSUPPORTED",
    });
    expect(native.signRequest).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const lastInit = () => fetchMock.mock.calls.at(-1)![1] as { body?: unknown; headers: Headers };

  it("an empty body sends no body key, for every method", async () => {
    await AttestClient.attestFetch("/p", { method: "POST", body: "" });
    expect("body" in lastInit()).toBe(false);
    await AttestClient.attestFetch("/p", { method: "PUT" });
    expect("body" in lastInit()).toBe(false);
    await AttestClient.attestFetch("/p");
    expect("body" in lastInit()).toBe(false);
    expect(native.signRequest.mock.calls[0]![0]).toMatchObject({ body: "" });
  });

  it("a string body without a content type gets text/plain;charset=UTF-8", async () => {
    await AttestClient.attestFetch("/p", { method: "POST", body: "hi" });
    expect(lastInit().headers.get("content-type")).toBe("text/plain;charset=UTF-8");
  });

  it("a Uint8Array or ArrayBuffer body without a content type gets application/octet-stream", async () => {
    await AttestClient.attestFetch("/p", { method: "POST", body: new Uint8Array([1, 2]) });
    expect(lastInit().headers.get("content-type")).toBe("application/octet-stream");
    await AttestClient.attestFetch("/p", { method: "POST", body: new Uint8Array([1]).buffer });
    expect(lastInit().headers.get("content-type")).toBe("application/octet-stream");
  });

  it.each(["Headers", "array", "record"])(
    "a caller content type given as %s is kept unchanged",
    async (kind) => {
      const headers =
        kind === "Headers"
          ? new Headers({ "Content-Type": "application/json" })
          : kind === "array"
            ? [["content-type", "application/json"]]
            : { "CONTENT-TYPE": "application/json" };
      await AttestClient.attestFetch("/p", {
        method: "POST",
        body: "{}",
        headers: headers as HeadersInit,
      });
      expect(lastInit().headers.get("content-type")).toBe("application/json");
    },
  );

  it.each(["Headers", "array", "record"])(
    "caller headers given as %s are kept beside the attest headers",
    async (kind) => {
      const headers =
        kind === "Headers"
          ? new Headers({ "x-caller": "yes" })
          : kind === "array"
            ? [["x-caller", "yes"]]
            : { "x-caller": "yes" };
      await AttestClient.attestFetch("/p", { headers: headers as HeadersInit });
      const sent = (fetchMock.mock.calls[0]![1] as { headers: Headers }).headers;
      expect(sent.get("x-caller")).toBe("yes");
      expect(sent.get("x-attest-test")).toBe("1");
    },
  );

  it("an absolute URL input is used as-is", async () => {
    await AttestClient.attestFetch("https://other.example.org/a/b?q=1");
    await AttestClient.attestFetch(new URL("https://other.example.org/c?d=2"));
    expect(fetchMock.mock.calls[0]![0]).toBe("https://other.example.org/a/b?q=1");
    expect(fetchMock.mock.calls[1]![0]).toBe("https://other.example.org/c?d=2");
    expect(signedPaths()).toEqual(["/a/b?q=1", "/c?d=2"]);
  });

  it("a relative input without a leading / resolves under baseUrl", async () => {
    await AttestClient.attestFetch("pay?x=1");
    expect(signedPaths()[0]).toBe("/v1/pay?x=1");
    expect(fetchMock.mock.calls[0]![0]).toBe(BASE + "/pay?x=1");
  });

  it("baseUrl with a path prefix is kept in PATH", async () => {
    await AttestClient.attestFetch("/pay");
    expect(signedPaths()[0]).toBe("/v1/pay");
  });

  it("requests are signed and sent in FIFO order", async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    native.signRequest.mockImplementation(async (req: { path: string }) => {
      order.push("sign " + req.path);
      if (req.path === "/v1/a") await gate;
      return {};
    });
    fetchMock.mockImplementation((u: string) => {
      order.push("send " + new URL(u).pathname);
      return Promise.resolve(new Response("ok"));
    });
    const all = Promise.all(["/a", "/b", "/c"].map((p) => AttestClient.attestFetch(p)));
    await Promise.resolve();
    release();
    await all;
    expect(order).toEqual([
      "sign /v1/a",
      "send /v1/a",
      "sign /v1/b",
      "send /v1/b",
      "sign /v1/c",
      "send /v1/c",
    ]);
  });

  it("401 attest_key_unknown -> resetKey, attest, one retry", async () => {
    fetchMock.mockResolvedValueOnce(unknownKey());
    const res = await AttestClient.attestFetch("/p");
    expect(await res.text()).toBe("ok");
    expect(native.resetKey).toHaveBeenCalledTimes(1);
    expect(native.attest).toHaveBeenCalledTimes(1);
    expect(native.signRequest).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a second 401 is returned, with no second recovery", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(unknownKey()));
    const res = await AttestClient.attestFetch("/p");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "attest_key_unknown" });
    expect(native.resetKey).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the 401 body stays readable and a non-JSON 401 does not recover", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 401 }));
    const res = await AttestClient.attestFetch("/p");
    expect(await res.text()).toBe("nope");
    expect(native.resetKey).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("E_KEY_INVALID from signRequest triggers recovery once", async () => {
    native.signRequest.mockRejectedValueOnce({ code: "E_KEY_INVALID", message: "gone" });
    const res = await AttestClient.attestFetch("/p");
    expect(await res.text()).toBe("ok");
    expect(native.resetKey).toHaveBeenCalledTimes(1);
    expect(native.attest).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a second E_KEY_INVALID is thrown as an AttestError", async () => {
    native.signRequest.mockRejectedValue({ code: "E_KEY_INVALID" });
    await expect(AttestClient.attestFetch("/p")).rejects.toMatchObject({ code: "E_KEY_INVALID" });
    expect(native.resetKey).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["blob", "formdata", "stream"])(
    "a %s body rejects E_UNSUPPORTED and sends nothing",
    async (kind) => {
      const body =
        kind === "blob"
          ? new Blob(["x"])
          : kind === "formdata"
            ? new FormData()
            : new ReadableStream();
      await expect(
        AttestClient.attestFetch("/p", { method: "POST", body: body as never }),
      ).rejects.toMatchObject({ code: "E_UNSUPPORTED" });
      expect(native.signRequest).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe("attest()", () => {
  it("two concurrent calls make one native call, and the next call makes a new one", async () => {
    let finish!: () => void;
    native.attest.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
    const a = AttestClient.attest();
    const b = AttestClient.attest();
    expect(a).toBe(b);
    finish();
    await Promise.all([a, b]);
    expect(native.attest).toHaveBeenCalledTimes(1);
    await AttestClient.attest();
    expect(native.attest).toHaveBeenCalledTimes(2);
  });

  it("a rejection is not cached", async () => {
    native.attest.mockRejectedValueOnce({ code: "E_ATTEST_REJECTED" });
    await expect(AttestClient.attest()).rejects.toMatchObject({ code: "E_ATTEST_REJECTED" });
    await AttestClient.attest();
    expect(native.attest).toHaveBeenCalledTimes(2);
  });
});

describe("configure", () => {
  it.each([
    { baseUrl: BASE, mode: "fake" },
    { baseUrl: "ftp://x.example.com", mode: "real" },
    { baseUrl: "not a url", mode: "real" },
    { baseUrl: "https://x.example.com/", mode: "real" },
  ])("rejects %j with E_NOT_CONFIGURED", async (opts) => {
    native.configure.mockClear();
    await expect(AttestClient.configure(opts as never)).rejects.toMatchObject({
      code: "E_NOT_CONFIGURED",
    });
    expect(native.configure).not.toHaveBeenCalled();
  });
});

describe("React Native URL polyfill", () => {
  it("configure and attestFetch never touch globalThis.URL members", async () => {
    const Real = globalThis.URL;
    class Stub {
      constructor(..._a: unknown[]) {}
      get pathname(): string {
        throw new Error("not implemented");
      }
      get search(): string {
        throw new Error("not implemented");
      }
      get protocol(): string {
        throw new Error("not implemented");
      }
    }
    globalThis.URL = Stub as unknown as typeof URL;
    try {
      await AttestClient.configure({ baseUrl: BASE, mode: "mock" });
      await AttestClient.attestFetch("/pay/café x?to=a%2Fb&n=1", { method: "POST", body: "{}" });
      expect(signedPaths()[0]).toBe("/v1" + k8.path);
      expect(fetchMock.mock.calls[0]![0]).toBe(BASE + k8.path);
    } finally {
      globalThis.URL = Real;
    }
  });
});

describe("attestFetch timeout and abort", () => {
  const never = () => new Promise<Response>(() => {});
  afterEach(() => vi.useRealTimers());

  it("a fetch that never resolves rejects with E_TIMEOUT at requestTimeoutMs and the next queued attestFetch proceeds", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 1000 });
    fetchMock.mockImplementationOnce(never);
    const first = AttestClient.attestFetch("/a").catch((e: unknown) => e);
    const second = AttestClient.attestFetch("/b");
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toMatchObject({ name: "AttestError", code: "E_TIMEOUT" });
    expect(await second).toBeInstanceOf(Response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("defaults to 30000 ms", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock" });
    fetchMock.mockImplementationOnce(never);
    const p = AttestClient.attestFetch("/a").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ code: "E_TIMEOUT" });
  });

  it("each KEY_UNKNOWN recovery attempt gets its own timeout", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 1000 });
    fetchMock.mockImplementationOnce(() => {
      return new Promise<Response>((res) => setTimeout(() => res(unknownKey()), 600));
    });
    fetchMock.mockImplementationOnce(() => {
      return new Promise<Response>((res) => setTimeout(() => res(new Response("ok")), 600));
    });
    const p = AttestClient.attestFetch("/a");
    await vi.advanceTimersByTimeAsync(1300);
    expect(await (await p).text()).toBe("ok");
  });

  it("requestTimeoutMs 0 disables the timeout", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 0 });
    let resolve!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (resolve = r)));
    let settled = false;
    const p = AttestClient.attestFetch("/a").finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(settled).toBe(false);
    resolve(new Response("late"));
    expect(await (await p).text()).toBe("late");
  });

  it("does not send requestTimeoutMs to the native module", async () => {
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 5 });
    expect(native.configure).toHaveBeenLastCalledWith({ baseUrl: BASE, mode: "mock" });
  });

  it("an already-aborted signal rejects without signing", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(AttestClient.attestFetch("/a", { signal: ac.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(native.signRequest).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a caller abort during fetch rejects with AbortError", async () => {
    const ac = new AbortController();
    fetchMock.mockImplementationOnce((_u: string, init: RequestInit) => {
      return new Promise<Response>((_res, rej) => {
        init.signal!.addEventListener("abort", () => rej(init.signal!.reason));
      });
    });
    const p = AttestClient.attestFetch("/a", { signal: ac.signal });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    ac.abort();
    const err = await p.catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(AttestError);
    expect(err).toBe(ac.signal.reason);
    expect((err as Error).name).toBe("AbortError");
  });

  it("a shared caller signal does not accumulate abort listeners", async () => {
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    for (let i = 0; i < 5; i++) {
      fetchMock.mockResolvedValueOnce(new Response("ok"));
      await AttestClient.attestFetch("/a", { signal: ac.signal });
    }
    const count = (spy: typeof add) => spy.mock.calls.filter((c) => c[0] === "abort").length;
    expect(count(add) - count(remove)).toBe(0);
  });

  it("without AbortSignal.any the fallback listener is removed too", async () => {
    (AbortSignal as { any?: unknown }).any = undefined;
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    fetchMock.mockResolvedValueOnce(new Response("ok"));
    await AttestClient.attestFetch("/a", { signal: ac.signal });
    expect(add.mock.calls.filter((c) => c[0] === "abort").length).toBeGreaterThan(0);
    expect(remove.mock.calls.filter((c) => c[0] === "abort").length).toBe(
      add.mock.calls.filter((c) => c[0] === "abort").length,
    );
  });

  it("on React Native a leaky AbortSignal.any is not used", async () => {
    vi.stubGlobal("navigator", { product: "ReactNative" });
    (AbortSignal as { any?: unknown }).any = (sources: AbortSignal[]) => {
      for (const s of sources) s.addEventListener("abort", () => {});
      return new AbortController().signal;
    };
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    for (let i = 0; i < 3; i++) {
      fetchMock.mockResolvedValueOnce(new Response("ok"));
      await AttestClient.attestFetch("/a", { signal: ac.signal });
    }
    const n = (spy: typeof add) => spy.mock.calls.filter((c) => c[0] === "abort").length;
    expect(n(add)).toBeGreaterThan(0);
    expect(n(add) - n(remove)).toBe(0);
  });

  it("the fallback listener is removed after a timeout and after a caller abort", async () => {
    (AbortSignal as { any?: unknown }).any = undefined;
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 1000 });
    const ac = new AbortController();
    const add = vi.spyOn(ac.signal, "addEventListener");
    const remove = vi.spyOn(ac.signal, "removeEventListener");
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
    const timedOut = AttestClient.attestFetch("/a", { signal: ac.signal }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await timedOut).toMatchObject({ code: "E_TIMEOUT" });
    fetchMock.mockImplementationOnce(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_res, rej) =>
          init.signal!.addEventListener("abort", () => rej(init.signal!.reason)),
        ),
    );
    const aborted = AttestClient.attestFetch("/b", { signal: ac.signal }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    ac.abort();
    await aborted;
    const n = (spy: typeof add) => spy.mock.calls.filter((c) => c[0] === "abort").length;
    expect(n(add)).toBeGreaterThan(0);
    expect(n(add) - n(remove)).toBe(0);
  });

  it("a caller abort while reading the body rejects res.text()", async () => {
    const ac = new AbortController();
    fetchMock.mockImplementationOnce((_u: string, init: RequestInit) => {
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode("partial"));
          init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
        },
      });
      return Promise.resolve(new Response(stream));
    });
    const res = await AttestClient.attestFetch("/a", { signal: ac.signal });
    const text = res.text();
    ac.abort();
    await expect(text).rejects.toBeDefined();
  });

  it("a stalled 401 body times out with E_TIMEOUT and the next request proceeds", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 1000 });
    fetchMock.mockImplementationOnce((_u: string, init: RequestInit) => {
      const stream = new ReadableStream({
        start(c) {
          init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
        },
      });
      return Promise.resolve(new Response(stream, { status: 401 }));
    });
    const first = AttestClient.attestFetch("/a").catch((e: unknown) => e);
    const second = AttestClient.attestFetch("/b");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await first).toMatchObject({ code: "E_TIMEOUT" });
    expect(await second).toBeInstanceOf(Response);
  });

  it("timeout and caller abort together settle and the queue proceeds", async () => {
    vi.useFakeTimers();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: 1000 });
    const ac = new AbortController();
    fetchMock.mockImplementationOnce(never);
    const first = AttestClient.attestFetch("/a", { signal: ac.signal }).catch((e: unknown) => e);
    const second = AttestClient.attestFetch("/b");
    await vi.advanceTimersByTimeAsync(999);
    ac.abort();
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBeDefined();
    expect(await second).toBeInstanceOf(Response);
  });

  it("an abort of a queued request rejects it before signing (M12)", async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
    const a = AttestClient.attestFetch("/a");
    const ac = new AbortController();
    const b = AttestClient.attestFetch("/b", { signal: ac.signal }).catch((e: unknown) => e);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    ac.abort();
    release(new Response("ok"));
    await a;
    expect(await b).toBe(ac.signal.reason);
    expect(native.signRequest).toHaveBeenCalledTimes(1);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 2147483648])(
    "rejects requestTimeoutMs %s with E_NOT_CONFIGURED",
    async (v) => {
      await expect(
        AttestClient.configure({ baseUrl: BASE, mode: "mock", requestTimeoutMs: v }),
      ).rejects.toMatchObject({ code: "E_NOT_CONFIGURED" });
    },
  );
});

describe("mockVerdict", () => {
  const sign = () => AttestClient.signRequest({ method: "POST", path: "/p", body: "{}" });
  const nativeMock = { "X-Attest-Platform": "android", "X-Attest-Mock-Verdict": "{}" };

  it("replaces the header that native returned and stays out of native configure", async () => {
    native.configure.mockClear();
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", mockVerdict: "untrusted" });
    native.signRequest.mockResolvedValue(nativeMock);
    expect(await sign()).toEqual({
      ...nativeMock,
      "X-Attest-Mock-Verdict": mockVerdictHeader("untrusted", "android"),
    });
    expect(native.configure.mock.calls).toEqual([[{ baseUrl: BASE, mode: "mock" }]]);
  });

  it("keeps the native header when it is not set, also after an earlier choice", async () => {
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", mockVerdict: "untrusted" });
    await AttestClient.configure({ baseUrl: BASE, mode: "mock" });
    native.signRequest.mockResolvedValue(nativeMock);
    expect(await sign()).toEqual(nativeMock);
  });

  it("never adds the header when native did not return it", async () => {
    await AttestClient.configure({ baseUrl: BASE, mode: "mock", mockVerdict: "trusted" });
    expect(await sign()).toEqual({ "x-attest-test": "1" });
  });

  it.each([
    ["real", "trusted"],
    ["mock", "nope"],
  ] as const)("mode %s with mockVerdict %s rejects E_NOT_CONFIGURED", async (mode, name) => {
    native.configure.mockClear();
    await expect(
      AttestClient.configure({ baseUrl: BASE, mode, mockVerdict: name as AttestMockVerdict }),
    ).rejects.toMatchObject({ code: "E_NOT_CONFIGURED" });
    expect(native.configure).not.toHaveBeenCalled();
  });
});

describe("review findings before rc.1", () => {
  it.each([undefined, null, 5])("baseUrl %s rejects E_NOT_CONFIGURED", async (baseUrl) => {
    await expect(
      AttestClient.configure({ baseUrl: baseUrl as unknown as string, mode: "mock" }),
    ).rejects.toMatchObject({ code: "E_NOT_CONFIGURED" });
  });

  it("resetKey waits for a running attest, so the next attest starts a new one", async () => {
    let finish!: () => void;
    native.attest.mockClear();
    native.resetKey.mockClear();
    native.attest.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
    const first = AttestClient.attest();
    const recovered = AttestClient.resetKey().then(() => AttestClient.attest());
    await vi.waitFor(() => expect(native.attest).toHaveBeenCalledTimes(1));
    expect(native.resetKey).not.toHaveBeenCalled();
    finish();
    await Promise.all([first, recovered]);
    expect(native.resetKey).toHaveBeenCalledTimes(1);
    expect(native.attest).toHaveBeenCalledTimes(2);
  });
});
