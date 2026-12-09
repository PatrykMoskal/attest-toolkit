import Foundation

/// Errors surfaced to JS. `code` values match packages/attest-native/src/errors.ts.
/// No description contains a URL.
public enum AttestKitError: Error, CustomStringConvertible, LocalizedError {
  case keychain(OSStatus)
  case nonceTimeout
  case nonceHTTP(Int)
  case keyInvalid
  case attestRejected
  case unsupported
  case notConfigured

  public var code: String {
    switch self {
    case .keychain: return "E_KEYCHAIN"
    case .nonceTimeout: return "E_NONCE_TIMEOUT"
    case .nonceHTTP(let n): return "E_NONCE_HTTP_\(n)"
    case .keyInvalid: return "E_KEY_INVALID"
    case .attestRejected: return "E_ATTEST_REJECTED"
    case .unsupported: return "E_UNSUPPORTED"
    case .notConfigured: return "E_NOT_CONFIGURED"
    }
  }

  public var description: String {
    switch self {
    case .keychain(let s): return "Keychain operation failed (status \(s))"
    case .nonceTimeout: return "Challenge request timed out"
    case .nonceHTTP(let n): return "Challenge request failed with HTTP status \(n)"
    case .keyInvalid: return "The attestation key is invalid"
    case .attestRejected: return "Attestation was rejected"
    case .unsupported: return "Attestation is not supported here"
    case .notConfigured: return "Attestation is not configured"
    }
  }

  public var errorDescription: String? { description }
}
