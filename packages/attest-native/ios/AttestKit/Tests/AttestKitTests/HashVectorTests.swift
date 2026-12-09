import XCTest

@testable import AttestKit

final class HashVectorTests: XCTestCase {
  func testAllHashVectors() throws {
    var url = URL(fileURLWithPath: #filePath)
    url.deleteLastPathComponent()
    for _ in 0..<5 { url.deleteLastPathComponent() }
    url.deleteLastPathComponent()
    let file = url.appendingPathComponent("test-vectors/hashing.json")
    let json = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
    let vectors = json["vectors"] as! [[String: Any]]
    XCTAssertEqual(vectors.count, 22)
    for v in vectors {
      let enc = v["bodyEncoding"] as! String
      let raw = v["body"] as! String
      let body: Data
      switch enc {
      case "base64": body = Data(base64Encoded: raw)!
      case "hex":
        var d = Data()
        var i = raw.startIndex
        while i < raw.endIndex {
          let j = raw.index(i, offsetBy: 2)
          d.append(UInt8(raw[i..<j], radix: 16)!)
          i = j
        }
        body = d
      default: body = Data(raw.utf8)
      }
      let got = AttestHashing.computeClientHashHex(
        method: v["method"] as! String, path: v["path"] as! String,
        nonce: v["nonce"] as! String, body: body)
      XCTAssertEqual(got, v["expectedSha256Hex"] as? String, v["id"] as? String ?? "")
    }
  }
}
