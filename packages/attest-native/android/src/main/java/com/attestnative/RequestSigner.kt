package com.attestnative

/**
 * Pure signing logic (no React Native types). On an unsupported device (no Play services) requests carry
 * the explicit "unverified" marker (SPEC §7.1, D8). On a supported device every Play Integrity failure
 * rejects with its code; there is no fallback to unverified.
 */
class RequestSigner(
  private val fetchNonce: (purpose: String) -> String,
  private val tokens: IntegrityTokens,
  private val isSupported: () -> Boolean,
  private val encode: (ByteArray) -> String,
) {
  fun attest() {
    if (isSupported()) tokens.warmUp()
  }

  fun reset() = tokens.reset()

  fun sign(method: String, path: String, body: ByteArray): Map<String, String> {
    val nonce = fetchNonce("assert")
    if (!isSupported()) {
      return mapOf("X-Attest-Platform" to "unverified", "X-Attest-Nonce" to nonce)
    }
    val requestHash = encode(AttestHashing.clientHash(method, path, nonce, body))
    return mapOf(
      "X-Attest-Platform" to "android",
      "X-Attest-Nonce" to nonce,
      "X-Attest-Token" to tokens.token(requestHash),
    )
  }
}
