# bank-host

Minimal React Native **host app** for `attest-native` and the fake-bank demo UI.

## Prerequisites

- `pnpm install` at the monorepo root (`attest-toolkit`)
- `pnpm --filter bank-server build && pnpm --filter bank-server start` (mock mode, port **3001**)
- Xcode (iOS) or Android SDK (emulator)

## Run

```bash
# Terminal 1 — API
cd ../.. && pnpm run demo:server
# Port busy? pnpm run stop:demo

# Terminal 2 — Metro
pnpm --filter bank-host start

# Terminal 3 — device
pnpm run demo:setup    # once after pnpm install: patches hermes podspec and missing Simulator.app handling
pnpm run demo:ios      # from repo root
# or
pnpm --filter bank-host ios
pnpm run demo:android
```

The app uses **mock** attestation and talks to:

- iOS Simulator: `http://localhost:3001`
- Android emulator: `http://10.0.2.2:3001`

Override with `BANK_API_URL` in your Metro env if needed.

## Native linking

`attest-native` autolinks via CocoaPods (iOS) and Gradle (Android). After changing native code:

```bash
cd ios && pod install   # CocoaPods 1.15+ recommended for RN 0.76
```

If Hermes pod fails on an older CocoaPods, upgrade: `gem install cocoapods` or use the Gemfile in `ios/`.

## Legacy `bank-app`

The older `examples/bank-app` folder only contained JS without `ios/` / `android/`. Use **bank-host** for runnable demos.