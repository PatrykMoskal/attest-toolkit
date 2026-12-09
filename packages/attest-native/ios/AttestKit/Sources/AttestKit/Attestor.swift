import CryptoKit
import Foundation

public protocol AppAttestService {
  var isSupported: Bool { get }
  func generateKey() async throws -> String
  func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data
  func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data
}

#if canImport(DeviceCheck)
  import DeviceCheck

  /// Real App Attest. Never constructed in unit tests.
  @available(iOS 14.0, macOS 11.0, *)
  public struct DCAppAttestServiceAdapter: AppAttestService {
    public init() {}
    public var isSupported: Bool { DCAppAttestService.shared.isSupported }

    public func generateKey() async throws -> String {
      do { return try await DCAppAttestService.shared.generateKey() } catch { throw Self.map(error) }
    }

    public func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
      do {
        return try await DCAppAttestService.shared.attestKey(keyId, clientDataHash: clientDataHash)
      } catch { throw Self.map(error) }
    }

    public func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
      do {
        return try await DCAppAttestService.shared.generateAssertion(
          keyId, clientDataHash: clientDataHash)
      } catch { throw Self.map(error) }
    }

    static func map(_ error: Error) -> AttestKitError {
      if let e = error as? AttestKitError { return e }
      if let dc = error as? DCError, dc.code == .invalidKey { return .keyInvalid }
      return .attestRejected
    }
  }
#endif

public actor Attestor {
  public typealias Register = @Sendable (_ keyId: String, _ attestationB64: String, _ nonce: String)
    async throws -> Void

  private let service: AppAttestService
  private let keyStore: KeyStore
  private let challenges: ChallengeClient
  private let register: Register

  private var inflight: (id: UInt64, task: Task<Void, Error>)?
  private var nextId: UInt64 = 0
  private var signTail: Task<Void, Never>?

  public init(
    service: AppAttestService, keyStore: KeyStore, challenges: ChallengeClient,
    register: @escaping Register
  ) {
    self.service = service
    self.keyStore = keyStore
    self.challenges = challenges
    self.register = register
  }

  /// Registers the device key once. Concurrent callers share one registration.
  public func attest() async throws {
    if let existing = inflight { return try await existing.task.value }
    nextId += 1
    let id = nextId
    let task = Task { try await self.performAttest() }
    inflight = (id, task)
    defer { if inflight?.id == id { inflight = nil } }
    try await task.value
  }

  private func performAttest() async throws {
    // Unsupported device (e.g. simulator): nothing to register; requests go out as "unverified".
    guard service.isSupported else { return }
    if try keyStore.load() != nil { return }
    let nonce = try await challenges.fetch(purpose: "attest")
    let hash = Data(SHA256.hash(data: Data(nonce.utf8)))
    var keyId: String?
    do {
      let id = try await service.generateKey()
      keyId = id
      let attestation = try await service.attestKey(id, clientDataHash: hash)
      try await register(id, attestation.base64EncodedString(), nonce)
      try keyStore.save(id)
    } catch {
      // Never keep a key the server did not accept.
      if keyId != nil { try? keyStore.delete() }
      throw Self.normalize(error)
    }
  }

  /// Signs one request. Calls are serialized so assertion counters stay in order (D5).
  public func sign(method: String, path: String, body: Data) async throws -> [String: String] {
    let prev = signTail
    let task = Task { () -> [String: String] in
      _ = await prev?.value
      return try await self.performSign(method: method, path: path, body: body)
    }
    signTail = Task { _ = try? await task.value }
    return try await task.value
  }

  private func performSign(method: String, path: String, body: Data) async throws -> [String:
    String]
  {
    guard service.isSupported else {
      // Explicit unverified marker (SPEC 7.1, D8). Only when App Attest is unsupported.
      let nonce = try await challenges.fetch(purpose: "assert")
      return ["X-Attest-Platform": "unverified", "X-Attest-Nonce": nonce]
    }
    guard let keyId = try keyStore.load() else { throw AttestKitError.keyInvalid }
    let nonce = try await challenges.fetch(purpose: "assert")
    let payload = AttestHashing.concatPayload(
      method: method.uppercased(), path: path, nonce: nonce, body: body)
    let hash = Data(SHA256.hash(data: payload))
    let assertion: Data
    do {
      assertion = try await service.generateAssertion(keyId, clientDataHash: hash)
    } catch { throw Self.normalize(error) }
    return [
      "X-Attest-Platform": "ios",
      "X-Attest-Nonce": nonce,
      "X-Attest-Key-Id": keyId,
      "X-Attest-Assertion": assertion.base64EncodedString(),
    ]
  }

  public func reset() async throws {
    try keyStore.delete()
  }

  private static func normalize(_ error: Error) -> Error {
    error is AttestKitError ? error : AttestKitError.attestRejected
  }
}
