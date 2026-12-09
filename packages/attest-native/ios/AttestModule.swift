import Foundation
import React

/// Thin adapter between the ObjC++ TurboModule shim (`AttestModule.mm`) and AttestKit.
/// All logic lives in `Attestor`, `ChallengeClient` and `MockGate`.
@objc(AttestImpl)
public class AttestImpl: NSObject {
  @objc public override init() { super.init() }

  private struct State {
    var mode: AttestMode
    var attestor: Attestor
    var challenges: ChallengeClient
  }

  private let lock = NSLock()
  private var state: State?

  private static var isDebugBuild: Bool {
    #if DEBUG
      return true
    #else
      return false
    #endif
  }

  private func current() -> State? {
    lock.lock()
    defer { lock.unlock() }
    return state
  }

  private func fail(_ reject: RCTPromiseRejectBlock, _ error: Error) {
    if let e = error as? AttestKitError {
      reject(e.code, e.description, nil)
    } else {
      // Fixed text: never forward system error descriptions (they can contain URLs).
      reject(AttestKitError.attestRejected.code, "Attestation failed", nil)
    }
  }

  private func run(
    _ reject: @escaping RCTPromiseRejectBlock, _ work: @escaping () async throws -> Void
  ) {
    Task {
      do { try await work() } catch { fail(reject, error) }
    }
  }

  @objc public func configure(
    _ options: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let baseUrl = options["baseUrl"] as? String, let url = URL(string: baseUrl),
      url.scheme != nil, url.host != nil
    else {
      fail(reject, AttestKitError.notConfigured)
      return
    }
    let mode: AttestMode
    do {
      mode = try MockGate.resolve(
        mode: (options["mode"] as? String) ?? "", isDebugBuild: Self.isDebugBuild)
    } catch {
      fail(reject, error)
      return
    }
    let challenges = ChallengeClient(baseURL: url)
    let register: Attestor.Register = { keyId, attestation, nonce in
      try await Self.postAttest(
        baseURL: url, keyId: keyId, attestation: attestation, nonce: nonce)
    }
    let attestor = Attestor(
      service: DCAppAttestServiceAdapter(), keyStore: KeychainKeyStore(),
      challenges: challenges, register: register)
    lock.lock()
    state = State(mode: mode, attestor: attestor, challenges: challenges)
    lock.unlock()
    resolve(nil)
  }

  @objc public func isSupported(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let s = current() else { return fail(reject, AttestKitError.notConfigured) }
    resolve(s.mode == .mock ? true : DCAppAttestServiceAdapter().isSupported)
  }

  @objc public func attest(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let s = current() else { return fail(reject, AttestKitError.notConfigured) }
    if s.mode == .mock { return resolve(nil) }
    run(reject) {
      try await s.attestor.attest()
      resolve(nil)
    }
  }

  @objc public func resetKey(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let s = current() else { return fail(reject, AttestKitError.notConfigured) }
    run(reject) {
      try await s.attestor.reset()
      resolve(nil)
    }
  }

  @objc public func signRequest(
    _ req: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let s = current() else { return fail(reject, AttestKitError.notConfigured) }
    guard let method = req["method"] as? String, let path = req["path"] as? String,
      let bodyB64 = req["body"] as? String, let body = Data(base64Encoded: bodyB64)
    else {
      return fail(reject, AttestKitError.notConfigured)
    }
    run(reject) {
      if s.mode == .mock {
        // Debug builds only (MockGate). Real mode never sends placeholder headers.
        let nonce = try await s.challenges.fetch(purpose: "assert")
        resolve(Self.mockHeaders(nonce: nonce))
        return
      }
      resolve(try await s.attestor.sign(method: method, path: path, body: body))
    }
  }

  @objc public func computeHashHexForTest(
    _ method: String,
    path: String,
    nonce: String,
    body bodyB64: String,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let body = Data(base64Encoded: bodyB64) else {
      return fail(reject, AttestKitError.notConfigured)
    }
    resolve(AttestHashing.computeClientHashHex(method: method, path: path, nonce: nonce, body: body))
  }

  private static func mockHeaders(nonce: String) -> [String: String] {
    [
      "X-Attest-Platform": "ios",
      "X-Attest-Nonce": nonce,
      "X-Attest-Mock-Verdict":
        "{\"trusted\":true,\"platform\":\"ios\",\"app\":\"genuine\",\"device\":\"strong\",\"risk\":\"low\",\"reasons\":[],\"raw\":{}}",
    ]
  }

  /// `POST /attest`: 204 means registered; any other outcome is `.attestRejected`.
  private static func postAttest(
    baseURL: URL, keyId: String, attestation: String, nonce: String
  ) async throws {
    var base = baseURL.absoluteString
    while base.hasSuffix("/") { base.removeLast() }
    guard let url = URL(string: "\(base)/attest") else { throw AttestKitError.notConfigured }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.timeoutInterval = 15
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONSerialization.data(withJSONObject: [
      "keyId": keyId, "attestation": attestation, "nonce": nonce,
    ])
    do {
      let (_, resp) = try await URLSession.shared.data(for: request)
      guard (resp as? HTTPURLResponse)?.statusCode == 204 else {
        throw AttestKitError.attestRejected
      }
    } catch let e as AttestKitError {
      throw e
    } catch let e as URLError where e.code == .timedOut {
      throw AttestKitError.nonceTimeout
    } catch {
      throw AttestKitError.attestRejected
    }
  }
}
