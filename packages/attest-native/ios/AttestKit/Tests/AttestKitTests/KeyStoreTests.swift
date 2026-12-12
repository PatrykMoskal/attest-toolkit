import Security
import XCTest

@testable import AttestKit

final class FakeKeychain: KeychainAPI {
  var items: [String: Data] = [:]
  var forcedStatus: OSStatus?
  private func key(_ q: [String: Any]) -> String {
    "\(q[kSecAttrService as String] ?? "")|\(q[kSecAttrAccount as String] ?? "")"
  }
  func add(_ q: [String: Any]) -> OSStatus {
    if let s = forcedStatus { return s }
    items[key(q)] = q[kSecValueData as String] as? Data
    return errSecSuccess
  }
  func copyMatching(_ q: [String: Any], _ out: inout AnyObject?) -> OSStatus {
    if let s = forcedStatus { return s }
    guard let d = items[key(q)] else { return errSecItemNotFound }
    out = d as NSData
    return errSecSuccess
  }
  func delete(_ q: [String: Any]) -> OSStatus {
    if let s = forcedStatus { return s }
    return items.removeValue(forKey: key(q)) == nil ? errSecItemNotFound : errSecSuccess
  }
}

final class KeyStoreTests: XCTestCase {
  var defaults: UserDefaults!
  override func setUp() {
    defaults = UserDefaults(suiteName: "attestkit-tests-\(UUID().uuidString)")!
  }

  func testSaveLoadDelete() throws {
    let store = KeychainKeyStore(keychain: FakeKeychain(), defaults: defaults)
    XCTAssertNil(try store.load())
    try store.save("key-1")
    XCTAssertEqual(try store.load(), "key-1")
    try store.save("key-2")
    XCTAssertEqual(try store.load(), "key-2")
    try store.delete()
    XCTAssertNil(try store.load())
    try store.delete()
  }

  func testReinstallClearsStaleKey() throws {
    let kc = FakeKeychain()
    let store = KeychainKeyStore(keychain: kc, defaults: defaults)
    try store.save("key-1")
    defaults.removeObject(forKey: "attest-native.installed")
    XCTAssertNil(try store.load())
    XCTAssertTrue(kc.items.isEmpty)
  }

  func testLockedKeychainWithoutMarkerThrowsAndKeepsItem() throws {
    let kc = FakeKeychain()
    let store = KeychainKeyStore(keychain: kc, defaults: defaults)
    try store.save("key-1")
    defaults.removeObject(forKey: "attest-native.installed")
    kc.forcedStatus = errSecInteractionNotAllowed
    XCTAssertThrowsError(try store.load()) {
      guard case AttestKitError.keychain(let s) = $0 else { return XCTFail("\($0)") }
      XCTAssertEqual(s, errSecInteractionNotAllowed)
      XCTAssertEqual(($0 as? AttestKitError)?.code, "E_KEYCHAIN")
    }
    XCTAssertEqual(kc.items.count, 1)
  }

  func testLockedKeychainWithMarkerThrows() throws {
    let kc = FakeKeychain()
    let store = KeychainKeyStore(keychain: kc, defaults: defaults)
    try store.save("key-1")
    kc.forcedStatus = errSecInteractionNotAllowed
    XCTAssertThrowsError(try store.load()) {
      guard case AttestKitError.keychain(let s) = $0 else { return XCTFail("\($0)") }
      XCTAssertEqual(s, errSecInteractionNotAllowed)
      XCTAssertEqual(($0 as? AttestKitError)?.code, "E_KEYCHAIN")
    }
    XCTAssertEqual(kc.items.count, 1)
  }

  func testUnexpectedStatusThrowsKeychainError() {
    let kc = FakeKeychain()
    kc.forcedStatus = errSecInteractionNotAllowed
    let store = KeychainKeyStore(keychain: kc, defaults: defaults)
    XCTAssertThrowsError(try store.save("k")) {
      guard case AttestKitError.keychain(let s) = $0 else { return XCTFail("\($0)") }
      XCTAssertEqual(s, errSecInteractionNotAllowed)
      XCTAssertEqual(($0 as? AttestKitError)?.code, "E_KEYCHAIN")
    }
    defaults.set(true, forKey: "attest-native.installed")
    XCTAssertThrowsError(try store.load())
    XCTAssertThrowsError(try store.delete())
  }

  #if os(iOS)
    func testRealKeychainRoundTrip() throws {
      let store = KeychainKeyStore(defaults: defaults)
      do {
        try store.delete()
      } catch AttestKitError.keychain(let s) where s == errSecMissingEntitlement {
        // Host-less SwiftPM test bundles carry no keychain entitlement (-34018).
        // Needs an app-hosted test target; run this inside the example app on device/CI.
        throw XCTSkip("Real Keychain unavailable in host-less test bundle (-34018)")
      }
      try store.save("real-key")
      XCTAssertEqual(try store.load(), "real-key")
      try store.delete()
      XCTAssertNil(try store.load())
    }
  #endif
}
