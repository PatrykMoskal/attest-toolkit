import XCTest

@testable import AttestKit

final class StubProtocol: URLProtocol {
  nonisolated(unsafe) static var handler: ((URLRequest) throws -> (Int, Data))?
  nonisolated(unsafe) static var requests: [URLRequest] = []
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    StubProtocol.requests.append(request)
    do {
      let (status, data) = try StubProtocol.handler!(request)
      let resp = HTTPURLResponse(
        url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
      client?.urlProtocol(self, didReceive: resp, cacheStoragePolicy: .notAllowed)
      client?.urlProtocol(self, didLoad: data)
      client?.urlProtocolDidFinishLoading(self)
    } catch {
      client?.urlProtocol(self, didFailWithError: error)
    }
  }
  override func stopLoading() {}
}

final class ChallengeClientTests: XCTestCase {
  func makeClient(_ base: String = "https://api.example.test/v1") -> ChallengeClient {
    StubProtocol.requests = []
    let cfg = URLSessionConfiguration.ephemeral
    cfg.protocolClasses = [StubProtocol.self]
    return ChallengeClient(baseURL: URL(string: base)!, session: URLSession(configuration: cfg))
  }
  let ok = Data(#"{"nonce":"abc","expiresAt":"x"}"#.utf8)

  func testFetchUsesPurposeAndPrefix() async throws {
    let c = makeClient()
    StubProtocol.handler = { _ in (200, self.ok) }
    let n = try await c.fetch(purpose: "attest")
    XCTAssertEqual(n, "abc")
    let r = StubProtocol.requests[0]
    XCTAssertEqual(r.httpMethod, "GET")
    XCTAssertEqual(r.url?.path, "/v1/attest/challenge")
    XCTAssertEqual(r.url?.query, "purpose=attest")
    XCTAssertEqual(r.timeoutInterval, 10)
  }

  func testNon2xxGivesNonceHTTP() async {
    let c = makeClient()
    StubProtocol.handler = { _ in (503, Data()) }
    do {
      _ = try await c.fetch(purpose: "assert")
      XCTFail()
    } catch let e as AttestKitError {
      guard case .nonceHTTP(503) = e else { return XCTFail("\(e)") }
      XCTAssertEqual(e.code, "E_NONCE_HTTP_503")
    } catch { XCTFail("\(error)") }
  }

  func testTimeoutGivesNonceTimeout() async {
    let c = makeClient()
    StubProtocol.handler = { _ in throw URLError(.timedOut) }
    do {
      _ = try await c.fetch(purpose: "assert")
      XCTFail()
    } catch let e as AttestKitError {
      guard case .nonceTimeout = e else { return XCTFail("\(e)") }
      XCTAssertEqual(e.code, "E_NONCE_TIMEOUT")
    } catch { XCTFail("\(error)") }
  }

  func testOneRetryOnTransportError() async throws {
    let c = makeClient()
    var n = 0
    StubProtocol.handler = { _ in
      n += 1
      if n == 1 { throw URLError(.networkConnectionLost) }
      return (200, self.ok)
    }
    let nonce = try await c.fetch(purpose: "assert")
    XCTAssertEqual(nonce, "abc")
    XCTAssertEqual(StubProtocol.requests.count, 2)
  }

  func testNoRetryAfterResponse() async {
    let c = makeClient()
    StubProtocol.handler = { _ in (500, Data()) }
    _ = try? await c.fetch(purpose: "assert")
    XCTAssertEqual(StubProtocol.requests.count, 1)
  }

  func testErrorTextHasNoURL() {
    let errs: [AttestKitError] = [
      .keychain(-25308), .nonceTimeout, .nonceHTTP(500), .keyInvalid, .attestRejected,
      .unsupported, .notConfigured,
    ]
    for e in errs {
      for s in [e.code, e.localizedDescription, "\(e)"] {
        XCTAssertFalse(s.contains("://"), s)
        XCTAssertFalse(s.contains("example.test"), s)
      }
    }
  }
}
