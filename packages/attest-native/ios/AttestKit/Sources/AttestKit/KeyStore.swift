import Foundation
import Security

public protocol KeyStore {
  func load() throws -> String?
  func save(_ keyId: String) throws
  func delete() throws
}

/// Thin wrapper over the Security framework so logic is testable without a real Keychain.
public protocol KeychainAPI {
  func add(_ q: [String: Any]) -> OSStatus
  func copyMatching(_ q: [String: Any], _ out: inout AnyObject?) -> OSStatus
  func delete(_ q: [String: Any]) -> OSStatus
}

public struct SystemKeychain: KeychainAPI {
  public init() {}
  public func add(_ q: [String: Any]) -> OSStatus { SecItemAdd(q as CFDictionary, nil) }
  public func copyMatching(_ q: [String: Any], _ out: inout AnyObject?) -> OSStatus {
    var result: CFTypeRef?
    let status = SecItemCopyMatching(q as CFDictionary, &result)
    out = result
    return status
  }
  public func delete(_ q: [String: Any]) -> OSStatus { SecItemDelete(q as CFDictionary) }
}

public final class KeychainKeyStore: KeyStore {
  static let service = "attest-native"
  static let account = "attestKeyId"
  static let installedMarker = "attest-native.installed"

  private let keychain: KeychainAPI
  private let defaults: UserDefaults

  public init(keychain: KeychainAPI = SystemKeychain(), defaults: UserDefaults = .standard) {
    self.keychain = keychain
    self.defaults = defaults
  }

  private var baseQuery: [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: Self.service,
      kSecAttrAccount as String: Self.account,
    ]
  }

  public func load() throws -> String? {
    // UserDefaults is wiped on uninstall but the Keychain is not: no marker means a stale item.
    if !defaults.bool(forKey: Self.installedMarker) {
      try delete()
      return nil
    }
    var q = baseQuery
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var out: AnyObject?
    let status = keychain.copyMatching(q, &out)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess else { throw AttestKitError.keychain(status) }
    guard let data = out as? Data, let s = String(data: data, encoding: .utf8) else { return nil }
    return s
  }

  public func save(_ keyId: String) throws {
    try deleteItem()
    var q = baseQuery
    q[kSecValueData as String] = Data(keyId.utf8)
    q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = keychain.add(q)
    guard status == errSecSuccess else { throw AttestKitError.keychain(status) }
    defaults.set(true, forKey: Self.installedMarker)
  }

  public func delete() throws {
    try deleteItem()
  }

  private func deleteItem() throws {
    let status = keychain.delete(baseQuery)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      throw AttestKitError.keychain(status)
    }
  }
}
