import { AttestError, toAttestError } from "./errors";
import { FifoQueue } from "./queue";

export type AttestFetchInit = Omit<RequestInit, "body"> & {
  body?: string | ArrayBuffer | Uint8Array;
};

export interface AttestFetchDeps {
  getBaseUrl(): string;
  sign(req: { method: string; path: string; body: Uint8Array }): Promise<Record<string, string>>;
  resetKey(): Promise<void>;
  attest(): Promise<void>;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function resolveUrl(input: string | URL, baseUrl: string): URL {
  if (input instanceof URL) {
    return input;
  }
  if (SCHEME.test(input)) {
    return new URL(input);
  }
  if (input.startsWith("/")) {
    return new URL(baseUrl + input);
  }
  return new URL(input, baseUrl + "/");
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
      const url = resolveUrl(input, deps.getBaseUrl());
      const path = url.pathname + url.search;
      const method = (init.method ?? "GET").toUpperCase();
      const bytes = bodyBytes(init.body);
      const sendsBody = method !== "GET" && method !== "HEAD";
      if (!sendsBody && bytes.length > 0) {
        throw new AttestError("E_UNSUPPORTED", `attestFetch: ${method} cannot carry a body`);
      }

      const sendOnce = async (): Promise<Response> => {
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
        const { body: _ignored, ...rest } = init;
        return fetch(url.href, {
          ...rest,
          headers: h,
          ...(sendsBody ? { body: bytes as Uint8Array<ArrayBuffer> } : {}),
        });
      };

      const recover = async (): Promise<void> => {
        await deps.resetKey();
        await deps.attest();
      };

      let response: Response;
      try {
        response = await sendOnce();
      } catch (e) {
        if (e instanceof AttestError && e.code === "E_KEY_INVALID") {
          await recover();
          return sendOnce();
        }
        throw e;
      }
      if (await isKeyUnknown(response)) {
        await recover();
        return sendOnce();
      }
      return response;
    });
  };
}
