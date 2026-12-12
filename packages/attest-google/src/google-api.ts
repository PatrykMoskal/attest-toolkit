import { AttestDependencyError } from "@attest-toolkit/core";
import type { GoogleDecodeHooks, PlayIntegrityPayload } from "./verifier.js";

const PACKAGE = "@googleapis/playintegrity";
const SCOPE = "https://www.googleapis.com/auth/playintegrity";
const DEFAULT_TIMEOUT_MS = 5000;

export interface PlayIntegrityClientLike {
  v1: {
    decodeIntegrityToken(
      p: { packageName: string; requestBody: { integrityToken: string } },
      o: { timeout: number; signal: AbortSignal },
    ): Promise<{ data: { tokenPayloadExternal?: PlayIntegrityPayload } }>;
  };
}

export interface GoogleApiDecodeOptions {
  /**
   * Service-account key: an object or its JSON text. Pass exactly one of `credentials` / `client`.
   * Service-account keys only; for ADC or Workload Identity Federation pass `client`.
   */
  credentials?: object | string;
  packageName: string;
  /** Per-call bound in ms. Default 5000. */
  timeoutMs?: number;
  /**
   * A ready Play Integrity client, and the supported way to use non-key auth. Skips the dynamic
   * import and all credential checks. For ADC or Workload Identity Federation, e.g.
   * `playintegrity({ version: "v1", auth: new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/playintegrity"] }) })`.
   * Pass exactly one of `credentials` / `client`.
   */
  client?: PlayIntegrityClientLike;
}

/** HTTP status as gaxios errors carry it: `response.status`, `status`, or a numeric `code`. */
function httpStatus(err: unknown): number | undefined {
  if (err === null || typeof err !== "object") return undefined;
  const e = err as {
    response?: { status?: unknown };
    status?: unknown;
    code?: unknown;
  };
  for (const v of [e.response?.status, e.status, e.code]) {
    if (typeof v === "number" && Number.isInteger(v)) return v;
    if (typeof v === "string" && /^[1-5]\d\d$/.test(v)) return Number(v);
  }
  return undefined;
}

const OAUTH_ERRORS: ReadonlySet<string> = new Set([
  "invalid_grant",
  "invalid_client",
  "unauthorized_client",
]);

/**
 * True when a 400 means "Google rejected the token". A 400 from the OAuth token
 * endpoint (bad or revoked service-account key, clock skew) is our credentials
 * failing, not the client's token. No `config.url` (injected clients) counts as
 * the Play Integrity call.
 */
function isTokenRejection(err: unknown): boolean {
  if (err === null || typeof err !== "object") return true;
  const e = err as {
    config?: { url?: unknown };
    response?: { data?: { error?: unknown } };
  };
  const oauth = e.response?.data?.error;
  if (typeof oauth === "string" && OAUTH_ERRORS.has(oauth)) return false;
  const url = e.config?.url;
  if (url === undefined) return true;
  try {
    // config.url is `unknown` on purpose (gaxios may hand us a string or a URL); String() is the
    // intended coercion and a failure is handled by the catch below.
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    return new URL(String(url)).host === "playintegrity.googleapis.com";
  } catch {
    return false;
  }
}

async function loadClient(
  opts: GoogleApiDecodeOptions,
  credentials: object,
  importer: (specifier: string) => Promise<unknown>,
): Promise<PlayIntegrityClientLike> {
  let mod: {
    auth: { JWT: new (o: object) => unknown };
    playintegrity: (o: { version: "v1"; auth: unknown }) => PlayIntegrityClientLike;
  };
  try {
    mod = (await importer(PACKAGE)) as typeof mod;
  } catch (cause) {
    throw new AttestDependencyError(
      `@attest-toolkit/google: createGoogleApiDecodeHooks needs the optional peer dependency "${PACKAGE}"; install it`,
      { cause },
    );
  }
  try {
    // JWT, not GoogleAuth({ credentials }) or fromJSON(): google-auth-library warns that both
    // are deprecated for externally sourced credentials. This path takes service-account keys only.
    const sa = credentials as {
      client_email?: unknown;
      private_key?: unknown;
      private_key_id?: unknown;
      universe_domain?: unknown;
      quota_project_id?: unknown;
    };
    const nonEmpty = (v: unknown): v is string => typeof v === "string" && v !== "";
    const auth = new mod.auth.JWT({
      email: sa.client_email,
      key: sa.private_key,
      keyId: sa.private_key_id,
      scopes: [SCOPE],
      ...(nonEmpty(sa.universe_domain) ? { universeDomain: sa.universe_domain } : {}),
      ...(nonEmpty(sa.quota_project_id) ? { quotaProjectId: sa.quota_project_id } : {}),
    });
    return mod.playintegrity({ version: "v1", auth });
  } catch (cause) {
    throw new AttestDependencyError(
      `@attest-toolkit/google: could not create the ${PACKAGE} client`,
      {
        cause,
      },
    );
  }
}

/**
 * A8: decodes Play Integrity tokens through Google's decodeIntegrityToken API.
 * HTTP 400 from the Play Integrity endpoint (Google rejects the token) throws a plain Error (SIGNATURE_INVALID).
 * The request is aborted at the deadline (timeoutMs).
 * Everything else - timeout, network, 401/403/404 (our credentials or package
 * are misconfigured), 429, 5xx, a missing peer - throws AttestDependencyError (503).
 */
export function createGoogleApiDecodeHooks(opts: GoogleApiDecodeOptions): GoogleDecodeHooks {
  return createGoogleApiDecodeHooksWithImporter(opts, (s) => import(s));
}

/** @internal Test seam: `importer` replaces `import()` of the optional peer. Not exported from the package index. */
export function createGoogleApiDecodeHooksWithImporter(
  opts: GoogleApiDecodeOptions,
  importer: (specifier: string) => Promise<unknown>,
): GoogleDecodeHooks {
  if ((opts.credentials === undefined) === (opts.client === undefined)) {
    throw new TypeError("@attest-toolkit/google: pass exactly one of credentials or client");
  }
  // Fail fast on bad credentials JSON, at creation rather than per request.
  let credentials: object = {};
  if (opts.client) {
    // A ready client: no credential parsing or checks.
  } else if (typeof opts.credentials === "string") {
    try {
      credentials = JSON.parse(opts.credentials) as object;
    } catch {
      // Never echo the value or the parser message: it is a secret.
      throw new TypeError("@attest-toolkit/google: credentials is not valid JSON");
    }
  } else {
    credentials = opts.credentials as object;
  }
  if (!opts.client) {
    if (credentials === null || typeof credentials !== "object") {
      throw new TypeError("@attest-toolkit/google: credentials must be a JSON object");
    }
    // Only service-account keys: the client is a JWT. Never echo values (secrets).
    const sa = credentials as { type?: unknown; client_email?: unknown; private_key?: unknown };
    const nonEmpty = (v: unknown): boolean => typeof v === "string" && v !== "";
    if (
      !nonEmpty(sa.client_email) ||
      !nonEmpty(sa.private_key) ||
      (sa.type !== undefined && sa.type !== "service_account")
    ) {
      throw new TypeError(
        "@attest-toolkit/google: credentials must be a service-account key (client_email and private_key strings)",
      );
    }
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    throw new TypeError("@attest-toolkit/google: timeoutMs must be a positive finite integer");
  }

  let clientPromise: Promise<PlayIntegrityClientLike> | undefined;
  const getClient = (): Promise<PlayIntegrityClientLike> => {
    if (opts.client) return Promise.resolve(opts.client);
    clientPromise ??= loadClient(opts, credentials, importer).catch((err: unknown) => {
      clientPromise = undefined; // do not cache a failure
      throw err;
    });
    return clientPromise;
  };

  return {
    packageName: opts.packageName,
    async decodeToken(token) {
      const client = await getClient();
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // Reject first so the race settles on the timeout, not on the client's AbortError.
          reject(
            new AttestDependencyError(
              `@attest-toolkit/google: Play Integrity decode timed out after ${timeoutMs} ms`,
            ),
          );
          // Abort so a late OAuth token cannot start the decode request after we gave up.
          controller.abort();
        }, timeoutMs);
      });
      let res: Awaited<ReturnType<PlayIntegrityClientLike["v1"]["decodeIntegrityToken"]>>;
      try {
        res = await Promise.race([
          client.v1.decodeIntegrityToken(
            { packageName: opts.packageName, requestBody: { integrityToken: token } },
            { timeout: timeoutMs, signal: controller.signal },
          ),
          timedOut,
        ]);
      } catch (err) {
        if (AttestDependencyError.is(err)) throw err;
        const status = httpStatus(err);
        if (status === 400 && isTokenRejection(err)) {
          throw new Error("@attest-toolkit/google: Play Integrity rejected the token (HTTP 400)", {
            cause: err,
          });
        }
        throw new AttestDependencyError(
          status !== undefined
            ? `@attest-toolkit/google: Play Integrity API failed (HTTP ${status})`
            : "@attest-toolkit/google: Play Integrity API unreachable",
          { cause: err },
        );
      } finally {
        clearTimeout(timer);
      }
      const payload = res?.data?.tokenPayloadExternal;
      if (!payload) {
        throw new Error(
          "@attest-toolkit/google: Play Integrity response had no tokenPayloadExternal",
        );
      }
      return payload;
    },
  };
}
