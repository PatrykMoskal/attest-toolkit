import CryptoKit
import Foundation

public enum AttestHashing {
  public static func computeClientHashHex(
    method: String,
    path: String,
    nonce: String,
    body: Data
  ) -> String {
    let payload = concatPayload(
      method: method.uppercased(),
      path: path,
      nonce: nonce,
      body: body
    )
    let digest = SHA256.hash(data: payload)
    return digest.map { String(format: "%02x", $0) }.joined()
  }

  public static func concatPayload(
    method: String,
    path: String,
    nonce: String,
    body: Data
  ) -> Data {
    var data = Data()
    data.append(Data(method.utf8))
    data.append(0x0A)
    data.append(Data(path.utf8))
    data.append(0x0A)
    data.append(Data(nonce.utf8))
    data.append(0x0A)
    data.append(body)
    return data
  }
}