import Foundation

public enum AttestMode: Equatable {
  case real
  case mock
}

/// Mock mode is allowed only in debug builds (B7). The module passes `#if DEBUG true #else false #endif`.
public enum MockGate {
  public static func allowed(isDebugBuild: Bool) -> Bool { isDebugBuild }

  /// Validates the native `mode` string. Unknown values are `E_NOT_CONFIGURED`; mock in a
  /// non-debug build is `E_UNSUPPORTED`.
  public static func resolve(mode: String, isDebugBuild: Bool) throws -> AttestMode {
    switch mode {
    case "real": return .real
    case "mock":
      guard allowed(isDebugBuild: isDebugBuild) else { throw AttestKitError.unsupported }
      return .mock
    default: throw AttestKitError.notConfigured
    }
  }
}
