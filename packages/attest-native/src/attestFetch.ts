import { AttestError, toAttestError } from "./errors";
import { FifoQueue } from "./queue";
import { resolveInput } from "./url";

export type AttestFetchInit = Omit<RequestInit, "body"> & {
  body?: string | ArrayBuffer | Uint8Array;
};

export interface AttestFetchDeps {
  getBaseUrl(): string;
  sign(req: { method: string; path: string; body: Uint8Array }): Promise<Record<string, string>>;
  resetKey(): Promise<void>;
  attest(): Promise<void>;
  /** Per-attempt timeout in ms; 0 disables it. */
  getTimeoutMs(): number;
}

function abortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

function bodyBytes(body: unknown): Uint8Array {
  if (body === undefined || body === null) {
    return new Uint8Array(0);
  }
  if (typeof body === "string") {
    return new TextEncoder().encode(body);
  }
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  throw new AttestError("E_UNSUPPORTED", "attestFetch: unsupported body type");
}

async function isKeyUnknown(response: Response): Promise<boolean> {
  if (response.status !== 401) {
    return false;
  }
  try {
    const json = (await response.clone().json()) as { error?: unknown } | null;
    return json?.error === "attest_key_unknown";
  } catch {
    return false;
  }
}

export function createAttestFetch(deps: AttestFetchDeps) {
  const queue = new FifoQueue();

  return function attestFetch(input: string | URL, init: AttestFetchInit = {}): Promise<Response> {
    return queue.run(async () => {
      const url = resolveInput(input, deps.getBaseUrl());
      const path = url.path + url.query;
      const href = url.origin + path;
      const method = (init.method ?? "GET").toUpperCase();
      const bytes = bodyBytes(init.body);
      const sendsBody = method !== "GET" && method !== "HEAD";
      if (!sendsBody && bytes.length > 0) {
        throw new AttestError("E_UNSUPPORTED", `attestFetch: ${method} cannot carry a body`);
      }

      const sendOnce = async (): Promise<{ response: Response; keyUnknown: boolean }> => {
        const callerSignal = init.signal ?? undefined;
        if (callerSignal?.aborted) {
          throw abortError(callerSignal);
        }
        let attestHeaders: Record<string, string>;
        try {
          attestHeaders = await deps.sign({ method, path, body: bytes });
        } catch (e) {
          throw toAttestError(e);
        }
        const h = new Headers(init.headers);
        for (const [k, v] of Object.entries(attestHeaders)) {
          h.set(k, v);
        }
        // Android's RN networking rejects a body without a content type.
        if (bytes.length > 0 && !h.has("content-type")) {
          h.set(
            "content-type",
            typeof init.body === "string" ? "text/plain;charset=UTF-8" : "application/octet-stream",
          );
        }
        const { body: _ignored, ...rest } = init;
        // Aborted on timeout. Without AbortSignal.any it also relays the caller's abort.
        const controller = new AbortController();
        let signal = controller.signal;
        let onCallerAbort: (() => void) | undefined;
        if (callerSignal) {
          // RN's AbortSignal.any leaks listeners on its sources, and RN's fetch buffers the body anyway.
          const useAny =
            typeof AbortSignal.any === "function" &&
            (globalThis as { navigator?: { product?: string } }).navigator?.product !==
              "ReactNative";
          if (useAny) {
            signal = AbortSignal.any([callerSignal, controller.signal]);
          } else {
            onCallerAbort = () => controller.abort(abortError(callerSignal));
            callerSignal.addEventListener("abort", onCallerAbort, { once: true });
            if (callerSignal.aborted) {
              onCallerAbort();
            }
          }
        }
        const timeoutMs = deps.getTimeoutMs();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          // Headers and, on a 401, the body are read inside the timed region.
          const work = (async (): Promise<{ response: Response; keyUnknown: boolean }> => {
            const response = await fetch(href, {
              ...rest,
              headers: h,
              signal,
              ...(sendsBody && bytes.length > 0 ? { body: bytes as Uint8Array<ArrayBuffer> } : {}),
            });
            return { response, keyUnknown: await isKeyUnknown(response) };
          })();
          let result: { response: Response; keyUnknown: boolean };
          if (timeoutMs > 0) {
            const timeout = new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                controller.abort();
                reject(new AttestError("E_TIMEOUT", "attestFetch: request timed out"));
              }, timeoutMs);
            });
            // The aborted work rejects too; that late rejection is not unhandled.
            work.catch(() => undefined);
            result = await Promise.race([work, timeout]);
          } else {
            result = await work;
          }
          return result;
        } finally {
          clearTimeout(timer);
          // RN's fetch (XHR) resolves after the whole body arrives, so nothing is left to abort here.
          if (onCallerAbort) {
            callerSignal?.removeEventListener("abort", onCallerAbort);
          }
        }
      };

      const recover = async (): Promise<void> => {
        await deps.resetKey();
        await deps.attest();
      };

      let result: { response: Response; keyUnknown: boolean };
      try {
        result = await sendOnce();
      } catch (e) {
        if (e instanceof AttestError && e.code === "E_KEY_INVALID") {
          await recover();
          return (await sendOnce()).response;
        }
        throw e;
      }
      if (result.keyUnknown) {
        await recover();
        return (await sendOnce()).response;
      }
      return result.response;
    });
  };
}
