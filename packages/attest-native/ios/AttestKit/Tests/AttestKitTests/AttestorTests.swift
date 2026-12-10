import CryptoKit
import XCTest

@testable import AttestKit

final class InMemoryKeyStore: KeyStore {
  var value: String?
  var loadError: Error?
  var deleteCount = 0
  func load() throws -> String? {
    if let e = loadError { throw e }
    return value
  }
  func save(_ keyId: String) throws { value = keyId }
  func delete() throws {
    deleteCount += 1
    value = nil
  }
}

final class FakeService: AppAttestService, @unchecked Sendable {
  var isSupported = true
  var generated = 0
  var attestHashes: [Data] = []
  var assertHashes: [Data] = []
  var attestError: Error?
  var assertError: Error?
  var delayNanos: UInt64 = 0
  func generateKey() async throws -> String {
    generated += 1
    if delayNanos > 0 { try await Task.sleep(nanoseconds: delayNanos) }
    return "key-\(generated)"
  }
  func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
    attestHashes.append(clientDataHash)
    if let e = attestError { throw e }
    return Data("attestation".utf8)
  }
  func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
    assertHashes.append(clientDataHash)
    if let e = assertError { throw e }
    return Data("assertion".utf8)
  }
}

final class RegisterRecorder: @unchecked Sendable {
  var calls: [(String, String, String)] = []
  var error: Error?
  func register(_ k: String, _ a: String, _ n: String) async throws {
    calls.append((k, a, n))
    try await Task.sleep(nanoseconds: 20_000_000)
    if let e = error { throw e }
  }
}

final class AttestorTests: XCTestCase {
  var service: FakeService!
  var store: InMemoryKeyStore!
  var reg: RegisterRecorder!
  var nonceCount = 0

  override func setUp() {
    service = FakeService()
    store = InMemoryKeyStore()
    reg = RegisterRecorder()
    nonceCount = 0
    StubProtocol.requests = []
    StubProtocol.handler = { _ in (200, Data(#"{"nonce":"nonce-1","expiresAt":"x"}"#.utf8)) }
  }

  func makeAttestor() -> Attestor {
    let cfg = URLSessionConfiguration.ephemeral
    cfg.protocolClasses = [StubProtocol.self]
    let challenges = ChallengeClient(
      baseURL: URL(string: "https://api.example.test")!, session: URLSession(configuration: cfg))
    let r = reg!
    return Attestor(
      service: service, keyStore: store, challenges: challenges,
      register: { try await r.register($0, $1, $2) })
  }

  func testAttestRegistersOnceAndStoresAfter204() async throws {
    let a = makeAttestor()
    try await a.attest()
    XCTAssertEqual(reg.calls.count, 1)
    XCTAssertEqual(reg.calls[0].0, "key-1")
    XCTAssertEqual(reg.calls[0].1, Data("attestation".utf8).base64EncodedString())
    XCTAssertEqual(reg.calls[0].2, "nonce-1")
    XCTAssertEqual(store.value, "key-1")
    XCTAssertEqual(service.attestHashes[0], Data(SHA256.hash(data: Data("nonce-1".utf8))))
    XCTAssertTrue(StubProtocol.requests[0].url!.absoluteString.contains("purpose=attest"))
  }

  func testSecondAttestMakesNoNetworkCall() async throws {
    let a = makeAttestor()
    try await a.attest()
    let before = StubProtocol.requests.count
    try await a.attest()
    XCTAssertEqual(StubProtocol.requests.count, before)
    XCTAssertEqual(reg.calls.count, 1)
    XCTAssertEqual(service.generated, 1)
  }

  func testRegistrationFailureDeletesKeyAndThrowsAttestRejected() async {
    reg.error = AttestKitError.attestRejected
    let a = makeAttestor()
    do {
      try await a.attest()
      XCTFail("expected throw")
    } catch let e as AttestKitError {
      XCTAssertEqual(e.code, "E_ATTEST_REJECTED")
    } catch { XCTFail("wrong error \(error)") }
    XCTAssertNil(store.value)
    XCTAssertGreaterThan(store.deleteCount, 0)
  }

  func testConcurrentAttestSharesOneRegistration() async throws {
    service.delayNanos = 30_000_000
    let a = makeAttestor()
    try await withThrowingTaskGroup(of: Void.self) { g in
      for _ in 0..<5 { g.addTask { try await a.attest() } }
      try await g.waitForAll()
    }
    XCTAssertEqual(reg.calls.count, 1)
    XCTAssertEqual(service.generated, 1)
  }

  func testSignProducesSpecHeaders() async throws {
    store.value = "key-9"
    let a = makeAttestor()
    let body = Data([0x01, 0x02, 0xFF])
    let h = try await a.sign(method: "post", path: "/x?y=1", body: body)
    XCTAssertEqual(h["X-Attest-Platform"], "ios")
    XCTAssertEqual(h["X-Attest-Nonce"], "nonce-1")
    XCTAssertEqual(h["X-Attest-Key-Id"], "key-9")
    XCTAssertEqual(h["X-Attest-Assertion"], Data("assertion".utf8).base64EncodedString())
    let hex = AttestHashing.computeClientHashHex(
      method: "POST", path: "/x?y=1", nonce: "nonce-1", body: body)
    XCTAssertEqual(service.assertHashes[0].map { String(format: "%02x", $0) }.joined(), hex)
    XCTAssertTrue(StubProtocol.requests[0].url!.absoluteString.contains("purpose=assert"))
  }

  func testNoStoredKeyIsKeyInvalid() async {
    let a = makeAttestor()
    do {
      _ = try await a.sign(method: "GET", path: "/", body: Data())
      XCTFail("expected throw")
    } catch let e as AttestKitError { XCTAssertEqual(e.code, "E_KEY_INVALID") } catch {
      XCTFail("\(error)")
    }
  }

  func testInvalidKeyMapsToKeyInvalid() async {
    store.value = "key-9"
    service.assertError = AttestKitError.keyInvalid
    let a = makeAttestor()
    do {
      _ = try await a.sign(method: "GET", path: "/", body: Data())
      XCTFail("expected throw")
    } catch let e as AttestKitError { XCTAssertEqual(e.code, "E_KEY_INVALID") } catch {
      XCTFail("\(error)")
    }
  }

  func testKeychainErrorNeverFallsBackToUnverified() async {
    store.loadError = AttestKitError.keychain(-25308)
    let a = makeAttestor()
    do {
      _ = try await a.sign(method: "GET", path: "/", body: Data())
      XCTFail("expected throw")
    } catch let e as AttestKitError { XCTAssertEqual(e.code, "E_KEYCHAIN") } catch {
      XCTFail("\(error)")
    }
  }

  func testUnsupportedAttestIsNoOp() async throws {
    service.isSupported = false
    let a = makeAttestor()
    try await a.attest()
    XCTAssertEqual(reg.calls.count, 0)
    XCTAssertEqual(service.generated, 0)
    XCTAssertNil(store.value)
    XCTAssertTrue(StubProtocol.requests.isEmpty)
  }

  func testUnsupportedSignSendsUnverifiedHeaders() async throws {
    service.isSupported = false
    let a = makeAttestor()
    let h = try await a.sign(method: "GET", path: "/", body: Data())
    XCTAssertEqual(h, ["X-Attest-Platform": "unverified", "X-Attest-Nonce": "nonce-1"])
    XCTAssertEqual(StubProtocol.requests.count, 1)
    XCTAssertTrue(StubProtocol.requests[0].url!.absoluteString.contains("purpose=assert"))
    XCTAssertTrue(service.assertHashes.isEmpty)
  }

  func testUnsupportedSignPropagatesNonceError() async {
    service.isSupported = false
    StubProtocol.handler = { _ in (503, Data()) }
    do {
      _ = try await makeAttestor().sign(method: "GET", path: "/", body: Data())
      XCTFail("expected throw")
    } catch let e as AttestKitError { XCTAssertEqual(e.code, "E_NONCE_HTTP_503") } catch {
      XCTFail("\(error)")
    }
  }

  func testResetDeletesStoredKey() async throws {
    store.value = "key-9"
    try await makeAttestor().reset()
    XCTAssertNil(store.value)
  }
}

final class MockGateTests: XCTestCase {
  func testMockRejectedWhenNotDebug() {
    XCTAssertFalse(MockGate.allowed(isDebugBuild: false))
    XCTAssertThrowsError(try MockGate.resolve(mode: "mock", isDebugBuild: false)) {
      XCTAssertEqual(($0 as? AttestKitError)?.code, "E_UNSUPPORTED")
    }
  }

  func testMockAllowedInDebug() throws {
    XCTAssertTrue(MockGate.allowed(isDebugBuild: true))
    XCTAssertEqual(try MockGate.resolve(mode: "mock", isDebugBuild: true), .mock)
  }

  func testRealAlwaysAllowedAndUnknownModeRejected() throws {
    XCTAssertEqual(try MockGate.resolve(mode: "real", isDebugBuild: false), .real)
    XCTAssertThrowsError(try MockGate.resolve(mode: "bogus", isDebugBuild: true)) {
      XCTAssertEqual(($0 as? AttestKitError)?.code, "E_NOT_CONFIGURED")
    }
  }
}
