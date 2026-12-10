# iOS Simulator troubleshooting

## `Simulator.app does not exist`

React Native tries to open:

`$(xcode-select -p)/Applications/Simulator.app`

If that path is missing:

1. **Free disk space** — Xcode reported ~8 GB needed for the iOS Simulator platform.
2. In **Xcode** → **Settings** → **Platforms**, download **iOS … Simulator**.
3. Or: `xcodebuild -downloadPlatform iOS`
4. Run once: `sudo xcodebuild -runFirstLaunch`

`pnpm run demo:setup` (run once after `pnpm install`; a plain install patches nothing) patches the RN CLI to boot the simulator with `simctl` when `Simulator.app` is missing (headless). You still need a simulator **runtime** installed for builds.

## CocoaPods / xcfilelist errors

If Xcode says it cannot load `Pods-BankHost-*-input-files.xcfilelist`, **`pod install` never finished**. From repo root:

```bash
pnpm run demo:pod-install
```

Always build with **`BankHost.xcworkspace`**, not `BankHost.xcodeproj`.

## Commands

```bash
pnpm run demo:server
pnpm run demo:metro
pnpm run demo:setup         # once after pnpm install
pnpm run demo:pod-install   # once, or after native dep changes
pnpm run demo:ios
```

## Without GUI

You can install and launch on a booted simulator without the Simulator window; use logs from Metro. To get the GUI back, complete the Xcode Simulator install above.