# Bare RN first

## Status

Accepted

## Context

Expo apps can use Apple and Google modules from other sources. A native module
for plain React Native is the common base. Source: SPEC.md section 9 (D11).

## Decision

- `@attest-toolkit/native` is a React Native native module (iOS Swift, Android Kotlin)
  for React Native 0.76 or later, new architecture. Its JS entry is
  `@attest-toolkit/native/src/index.tsx`.
- 1.0 ships no Expo config plugin.
- The testable core is separate: `ios/AttestKit` (SwiftPM) and plain-JDK
  Kotlin files, so tests run without an app.

## Consequences

- An Expo app needs a development build and a prebuild. Expo Go does not
  work.
- An Expo config plugin is future work. See
  [future-roadmap.md](../archive/future-roadmap.md).
- Expo users can use the official module instead of this package.
