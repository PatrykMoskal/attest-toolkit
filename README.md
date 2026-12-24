# attest-toolkit

Device attestation for React Native apps. iOS App Attest and Android Play Integrity give one server verdict. The server checks each request against a policy.

- Client: `@attest-toolkit/native` signs each request.
- Server: Express middleware verifies it, with single-use nonces and replay protection.

## Status

Release candidate. No complete run on a physical phone is recorded yet.

- **iOS:** the server verifier accepts genuine proofs from [a public iPhone sample](./test-vectors/third-party/devicecheck-appattest/README.md). The client has run only on the simulator, where App Attest is not available. A device run needs a paid Apple Developer Program membership. If you have one, you can help: follow the [iOS device run](./docs/device-runs/ios-device-run.md) and open an issue with the result.
- **Android:** the device session is prepared but not recorded yet.

## Install

Requires Node 24 or later and Express 4.21+ or 5.

```bash
npm install @attest-toolkit/native                      # React Native app
npm install @attest-toolkit/core @attest-toolkit/middleware-express express \
  @attest-toolkit/apple @attest-toolkit/google \
  @attest-toolkit/store-memory @attest-toolkit/store-redis       # server (pick the platforms and store you use)
```

## Server quickstart

<!-- snippet: docs/snippets/server-quickstart.ts -->
```ts
import { createNodeAppAttestHooks } from "@attest-toolkit/apple";
import { require } from "@attest-toolkit/core";
import { attest, createAttestRouter } from "@attest-toolkit/middleware-express";
import { MemoryAttestStore } from "@attest-toolkit/store-memory";
import express from "express";

// Android also needs config.google and googleHooks: see Production checklist in docs/integration.md.
const deps = {
  store: new MemoryAttestStore(),
  config: { mode: "real" as const, apple: { appIds: ["TEAMID.com.example.app"] } },
  appleHooks: createNodeAppAttestHooks(),
};
const policy = require({ app: "genuine", device: ["strong", "standard"] }).onFail("step-up");

const app = express();
app.use(createAttestRouter(deps));
app.post("/transfer", ...attest(deps, { policy }), (req, res) => {
  res.json({ ok: true, amount: (req.body as { amount?: number }).amount });
});
app.listen(3000);
```

## Client quickstart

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

## Packages

| Package | Role |
|---|---|
| [`@attest-toolkit/native`](./packages/attest-native) | React Native client (Swift and Kotlin) |
| [`@attest-toolkit/core`](./packages/attest-core) | Types, policy, config, hashing |
| [`@attest-toolkit/apple`](./packages/attest-apple) | iOS verification |
| [`@attest-toolkit/google`](./packages/attest-google) | Android verification |
| [`@attest-toolkit/store-memory`](./packages/attest-store-memory) | In-memory store (development) |
| [`@attest-toolkit/store-redis`](./packages/attest-store-redis) | Redis store and rate limiter |
| [`@attest-toolkit/middleware-express`](./packages/attest-middleware-express) | Express middleware |

## Docs

- [SPEC.md](./SPEC.md): the API contract.
- [docs/integration.md](./docs/integration.md): body parsers, proxies, Redis, production checklist.
- [docs/threat-model.md](./docs/threat-model.md): what attestation does and does not protect.
- [docs/hashing-spec.md](./docs/hashing-spec.md): the request hash.
- [examples/bank-host](./examples/bank-host/README.md): demo app. Run `pnpm demo:setup` once, then `pnpm demo:server`.
- [ROADMAP.md](./ROADMAP.md): release status.
- [RELEASING.md](./RELEASING.md): how to cut a release (owner steps).
- [CONTRIBUTING.md](./CONTRIBUTING.md): set up, checks and rules.
- [SECURITY.md](./SECURITY.md): report a vulnerability privately.

## License

MIT
