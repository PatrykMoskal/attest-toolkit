import Foundation

public final class ChallengeClient {
  private let baseURL: URL
  private let session: URLSession

  public init(baseURL: URL, session: URLSession = .shared) {
    self.baseURL = baseURL
    self.session = session
  }

  private static let retryable: Set<URLError.Code> = [
    .networkConnectionLost, .notConnectedToInternet, .cannotConnectToHost,
    .cannotFindHost, .dnsLookupFailed,
  ]

  public func fetch(purpose: String) async throws -> String {
    var base = baseURL.absoluteString
    while base.hasSuffix("/") { base.removeLast() }
    let allowed = CharacterSet.urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+#"))
    let p = purpose.addingPercentEncoding(withAllowedCharacters: allowed) ?? purpose
    guard let url = URL(string: "\(base)/attest/challenge?purpose=\(p)") else {
      throw AttestKitError.notConfigured
    }
    var req = URLRequest(url: url)
    req.httpMethod = "GET"
    req.timeoutInterval = 10
    req.setValue("application/json", forHTTPHeaderField: "Accept")

    var attempt = 0
    while true {
      do {
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw AttestKitError.nonceHTTP(0) }
        guard (200..<300).contains(http.statusCode) else {
          throw AttestKitError.nonceHTTP(http.statusCode)
        }
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let nonce = obj["nonce"] as? String, !nonce.isEmpty
        else { throw AttestKitError.nonceHTTP(http.statusCode) }
        return nonce
      } catch let e as AttestKitError {
        throw e
      } catch let e as URLError {
        if e.code == .timedOut { throw AttestKitError.nonceTimeout }
        if attempt == 0, Self.retryable.contains(e.code) {
          attempt += 1
          continue
        }
        // Unreachable server after the retry: report as a timeout (no URL in the error).
        throw AttestKitError.nonceTimeout
      }
    }
  }
}
