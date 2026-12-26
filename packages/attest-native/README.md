# @attest-toolkit/native

React Native TurboModule for iOS App Attest and Android Play Integrity. Needs React Native 0.76 or later.

```bash
npm install @attest-toolkit/native
cd ios && pod install
```

## Quickstart

<!-- snippet: docs/snippets/client-quickstart.tsx -->
```tsx
import AttestClient from "@attest-toolkit/native";

// Call once at app start.
export async function setupAttest() {
  await AttestClient.configure({
    baseUrl: "https://api.example.com",
    mode: "real",
    // Replace with your Google Cloud project number. Android real mode requires it.
    androidCloudProjectNumber: "123456789012",
  });
  await AttestClient.attest();
}

export async function transfer(amount: number) {
  const res = await AttestClient.attestFetch("https://api.example.com/transfer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount }),
  });
  return res.json();
}
```

Call order: `configure`, then `attest`, then requests.

## API

Import the default export: `import AttestClient from "@attest-toolkit/native"`. `attestFetch` is a method of it, not a named export.

| Export | Purpose |
|---|---|
| `AttestClient.configure({ baseUrl, mode, androidCloudProjectNumber?, requestTimeoutMs?, mockVerdict? })` | Set the server and mode. Call it first. `requestTimeoutMs` is the `attestFetch` timeout for each network attempt: default `30000`, `0` disables it. |
| `AttestClient.attestFetch(url, init?)` | Sign and send a request. Recovers from `KEY_UNKNOWN` once. |
| `AttestClient.isSupported()` | `false` when the device cannot attest. |
| `AttestClient.attest()` | Register the device key (iOS) or warm up the provider (Android). Idempotent. |
| `AttestClient.signRequest({ method, path, body })` | Return the headers for a request you send yourself. |
| `AttestClient.resetKey()` | Delete the local key. |
| `AttestError`, `toAttestError` | Error class and mapper. `error.code` is an `AttestErrorCode`. |
| Types `AttestationMode`, `AttestErrorCode`, `AttestFetchInit`, `AttestClientConfigure`, `AttestMockVerdict`, `SignRequestParams` | Public types. |

## Options

| Option | Meaning |
|---|---|
| `baseUrl` | http(s) URL of your server, with no trailing `/`. |
| `mode` | `"real"`, or `"mock"` (debug builds only). |
| `androidCloudProjectNumber` | Google Cloud project number. Required in `real` mode on Android. |
| `mockVerdict` | Mock mode only. The verdict that the mock server receives: `"trusted"` (default), `"unrecognized-app"`, `"untrusted"` or `"key-unknown"`. Use it to test step-up and deny on a simulator. With `mode: "real"`, `configure` rejects `E_NOT_CONFIGURED`. |

## iOS: App Attest

1. In Xcode, add the App Attest capability to the app target.
2. Set the entitlement `com.apple.developer.devicecheck.appattest-environment` to `development` for debug builds and `production` for release builds. See the files in [examples/bank-host/ios/BankHost](https://github.com/PatrykMoskal/attest-toolkit/blob/main/examples/bank-host/ios/BankHost).
3. App Attest does not run on the iOS Simulator. Use `mode: "mock"` there, or a real device.

## Android: Play Integrity

1. Create a Google Cloud project. Enable the Play Integrity API.
2. Link the project to your app in the Google Play Console.
3. Pass the project number as `androidCloudProjectNumber`.
4. Give the server the same project number (`config.google.cloudProjectNumber`) and a service account that can decode tokens.

## Path and body contract

The server hashes `METHOD`, `PATH`, the nonce and the raw body bytes ([hashing-spec.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/docs/hashing-spec.md)).

- `PATH` (K8) is the percent-encoded path plus `?query`, exactly as sent. `attestFetch` builds it and the request URL from one parse, so they always match.
- The body (K7) is the exact bytes sent. The body must be a string, `ArrayBuffer` or `Uint8Array`. Do not re-serialize it after signing.
- `GET` and `HEAD` cannot carry a body.
- With `signRequest`, you must send the same method, path and bytes that you signed.

## Errors

Every method rejects with an `AttestError`, except the network call inside `attestFetch`. If `fetch()` itself fails after signing, that error reaches you unchanged: it has no `AttestError.code`, and its message is not scrubbed of URLs. Handle both cases. `AttestError` messages never contain a URL.

| Code | Meaning | App action |
|---|---|---|
| `E_NOT_CONFIGURED` | `configure()` is missing or invalid. | Fix the config. |
| `E_UNSUPPORTED` | The device cannot attest, or the request shape is invalid (for example a `GET` with a body). | Fix the request. If the device is unsupported, decide whether to send it unverified. |
| `E_NONCE_TIMEOUT` | The challenge or registration timed out. | Retry. |
| `E_TIMEOUT` | An `attestFetch` request got no response within `requestTimeoutMs` (default 30 s). | Retry only idempotent requests; for others, check server state first (the server may have processed it). |
| `E_ATTEST_REJECTED` | The platform rejected the attestation. | Stop. Do not send the request. |
| `E_KEY_INVALID` | The device key is no longer valid. | `attestFetch` already resets the key, attests again and retries once, so this error means that recovery failed: stop. If you use `signRequest`, call `resetKey()`, attest and retry yourself. |
| `E_KEYCHAIN` | The key store failed. | Stop. |
| `E_NONCE_HTTP_<n>` | The challenge endpoint answered HTTP `n` (0 = no valid response). | Retry if `n` is 0 or 500 or more. Otherwise stop. |
| `E_INTEGRITY_<n>` | Play Integrity error code `n`. | Retry. |
| any other code | Unknown. | Stop. |

`attestFetch` already re-registers once on `KEY_UNKNOWN`. Your app does not handle it. The mapping above is in [examples/bank-host/src/attestErrors.ts](https://github.com/PatrykMoskal/attest-toolkit/blob/main/examples/bank-host/src/attestErrors.ts).

MIT. Contract: [SPEC.md](https://github.com/PatrykMoskal/attest-toolkit/blob/main/SPEC.md) §7.1.
