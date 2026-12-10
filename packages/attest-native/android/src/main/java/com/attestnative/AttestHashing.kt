package com.attestnative

import java.security.MessageDigest

object AttestHashing {
  fun computeClientHashHex(
    method: String,
    path: String,
    nonce: String,
    body: ByteArray,
  ): String {
    val payload = concatPayload(method.uppercase(), path, nonce, body)
    val digest = MessageDigest.getInstance("SHA-256").digest(payload)
    return digest.joinToString("") { "%02x".format(it) }
  }

  fun concatPayload(method: String, path: String, nonce: String, body: ByteArray): ByteArray {
    val methodBytes = method.toByteArray(Charsets.UTF_8)
    val pathBytes = path.toByteArray(Charsets.UTF_8)
    val nonceBytes = nonce.toByteArray(Charsets.UTF_8)
    return methodBytes + byteArrayOf(0x0A) +
      pathBytes + byteArrayOf(0x0A) +
      nonceBytes + byteArrayOf(0x0A) +
      body
  }

  /** Raw SHA-256 clientHash (SPEC §7.2). The caller base64-encodes it for Play Integrity `requestHash`. */
  fun clientHash(method: String, path: String, nonce: String, body: ByteArray): ByteArray =
    MessageDigest.getInstance("SHA-256").digest(concatPayload(method.uppercase(), path, nonce, body))
}
