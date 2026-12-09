import CryptoKit
import DeviceCheck
import Foundation
import React

/// Swift implementation behind the ObjC++ TurboModule shim (`AttestModule.mm`).
@objc(AttestImpl)
public class AttestImpl: NSObject {
  @objc public override init() { super.init() }

  private var baseUrl: String = ""
  private var mode: String = "real"
  private let signQueue = DispatchQueue(label: "com.attest.sign")
  private var keyId: String?
  private let keychainService = "com.attest.toolkit"

  @objc public func configure(
    _ options: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let baseUrl = options["baseUrl"] as? String else {
      reject("E_CONFIG", "baseUrl required", nil)
      return
    }
    self.baseUrl = baseUrl
    self.mode = (options["mode"] as? String) ?? "real"
    resolve(nil)
  }

  @objc public func isSupported(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if mode == "mock" {
      resolve(true)
      return
    }
    if #available(iOS 14.0, *) {
      resolve(DCAppAttestService.shared.isSupported)
    } else {
      resolve(false)
    }
  }

  @objc public func attest(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    if mode == "mock" {
      resolve(nil)
      return
    }
    guard #available(iOS 14.0, *), DCAppAttestService.shared.isSupported else {
      resolve(nil)
      return
    }
    DCAppAttestService.shared.generateKey { keyId, error in
      if let error = error {
        reject("E_ATTEST", error.localizedDescription, error)
        return
      }
      guard let keyId = keyId else {
        reject("E_ATTEST", "missing key", nil)
        return
      }
      self.saveKeyId(keyId)
      self.keyId = keyId
      resolve(nil)
    }
  }

  @objc public func resetKey(
    _ resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    deleteKeyId()
    self.keyId = nil
    resolve(nil)
  }

  @objc public func signRequest(
    _ req: NSDictionary,
    resolve: @escaping RCTPromiseResolveBlock,
    reject: @escaping RCTPromiseRejectBlock
  ) {
    signQueue.async {
      guard let method = req["method"] as? String,
            let path = req["path"] as? String,
            let bodyB64 = req["body"] as? String,
            let body = Data(base64Encoded: bodyB64) else {
        reject("E_SIGN", "invalid request", nil)
        return
      }
      self.fetchChallenge { nonceResult in
        switch nonceResult {
        case .failure(let error):
          reject("E_NONCE", error.localizedDescription, error)
        case .success(let nonce):
          if self.mode == "mock" {
            resolve(self.mockHeaders(nonce: nonce))
            return
          }
          guard #available(iOS 14.0, *),
                DCAppAttestService.shared.isSupported,
                let keyId = self.loadKeyId() else {
            resolve(self.unverifiedHeaders(nonce: nonce))
            return
          }
          let hashData = AttestHashing.concatPayload(
            method: method.uppercased(),
            path: path,
            nonce: nonce,
            body: body
          )
          let digest = Data(SHA256.hash(data: hashData))
          DCAppAttestService.shared.generateAssertion(keyId, clientDataHash: digest) { assertion, error in
            if let error = error {
              reject("E_ASSERTION", error.localizedDescription, error)
              return
            }
            guard let assertion = assertion else {
              reject("E_ASSERTION", "missing assertion", nil)
              return
            }
            resolve([
              "X-Attest-Platform": "ios",
              "X-Attest-Nonce": nonce,
              "X-Attest-Key-Id": keyId,
              "X-Attest-Assertion": assertion.base64EncodedString(),
            ])
          }
        }
      }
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
      reject("E_HASH", "invalid body", nil)
      return
    }
    resolve(AttestHashing.computeClientHashHex(method: method, path: path, nonce: nonce, body: body))
  }

  private func fetchChallenge(completion: @escaping (Result<String, Error>) -> Void) {
    guard let url = URL(string: "\(baseUrl)/attest/challenge") else {
      completion(.failure(NSError(domain: "Attest", code: 1)))
      return
    }
    var request = URLRequest(url: url)
    request.httpMethod = "GET"
    URLSession.shared.dataTask(with: request) { data, _, error in
      if let error = error {
        completion(.failure(error))
        return
      }
      guard let data = data,
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let nonce = json["nonce"] as? String else {
        completion(.failure(NSError(domain: "Attest", code: 2)))
        return
      }
      completion(.success(nonce))
    }.resume()
  }

  private func mockHeaders(nonce: String) -> [String: String] {
    [
      "X-Attest-Platform": "ios",
      "X-Attest-Nonce": nonce,
      "X-Attest-Mock-Verdict": "{\"trusted\":true,\"platform\":\"ios\",\"app\":\"genuine\",\"device\":\"strong\",\"risk\":\"low\",\"reasons\":[],\"raw\":{}}",
    ]
  }

  private func unverifiedHeaders(nonce: String) -> [String: String] {
    [
      "X-Attest-Platform": "unverified",
      "X-Attest-Nonce": nonce,
    ]
  }

  private func saveKeyId(_ keyId: String) {
    let data = Data(keyId.utf8)
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: "attestKeyId",
      kSecValueData as String: data,
    ]
    SecItemDelete(query as CFDictionary)
    SecItemAdd(query as CFDictionary, nil)
  }

  private func deleteKeyId() {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: "attestKeyId",
    ]
    SecItemDelete(query as CFDictionary)
  }

  private func loadKeyId() -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: keychainService,
      kSecAttrAccount as String: "attestKeyId",
      kSecReturnData as String: true,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess, let data = item as? Data else { return nil }
    return String(data: data, encoding: .utf8)
  }
}