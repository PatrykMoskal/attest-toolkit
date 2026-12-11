# @attest-toolkit/google

Android Play Integrity verification for attest-toolkit.

```bash
npm install @attest-toolkit/google @googleapis/playintegrity
```

`@googleapis/playintegrity` (18 to 28) is an optional peer. You need it for `createGoogleApiDecodeHooks`.

## API

| Export | Purpose |
|---|---|
| `createGoogleApiDecodeHooks(options)` | Decode tokens with Google's API. |
| `createPlayIntegrityDecodeHooks(decode)` | Wrap your own decoder. See [integration.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/integration.md#custom-google-decoder). |
| `verifyAndroidToken` | Verify a decoded token against the request. |
| Types `GoogleDecodeHooks`, `PlayIntegrityPayload`, `GoogleVerifierConfig`, `GoogleApiDecodeOptions`, `PlayIntegrityClientLike` | Public types. |

```ts
import { createGoogleApiDecodeHooks } from "@attest-toolkit/google";

let credentials: object;
try {
  credentials = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON ?? "") as object;
} catch {
  // Never echo the parse error: it can contain the secret.
  throw new Error("GOOGLE_APPLICATION_CREDENTIALS_JSON is not valid JSON");
}

const googleHooks = createGoogleApiDecodeHooks({ credentials, packageName: "com.example.app" });
```

## Options

| Option | Meaning |
|---|---|
| `credentials` | Service-account JSON. Pass exactly one of `credentials` and `client`. |
| `client` | A ready Google client (Application Default Credentials, Workload Identity). |
| `packageName` | Your Android package name. |
| `timeoutMs` | Decode timeout. Default 5000. |

Set `config.google = { packageName, cloudProjectNumber, maxTokenAgeSec? }` on the middleware. `maxTokenAgeSec` defaults to 60.

## Errors

| Error | When |
|---|---|
| `TypeError` at creation | Bad credentials, both or neither of `credentials` and `client`, bad `timeoutMs`. |
| `AttestDependencyError` | Timeout, network error, HTTP 401, 403, 404, 429 or 5xx, missing peer, or a failed OAuth call. The server answers 503. |
| Plain error (`SIGNATURE_INVALID`) | The Play Integrity endpoint answers 400 (the token is bad), or its response has no payload. |

MIT. Node 24 or later. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.
