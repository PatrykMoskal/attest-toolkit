package com.attestnative

import java.security.MessageDigest
import java.util.Base64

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

  fun encodeClientHashBase64(method: String, path: String, nonce: String, body: ByteArray): String {
    val hash = MessageDigest.getInstance("SHA-256").digest(concatPayload(method.uppercase(), path, nonce, body))
    return Base64.getEncoder().encodeToString(hash)
  }
}