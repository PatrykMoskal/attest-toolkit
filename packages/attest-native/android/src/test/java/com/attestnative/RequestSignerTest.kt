package com.attestnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Test

class RequestSignerTest {
  private val enc: (ByteArray) -> String = { java.util.Base64.getEncoder().encodeToString(it) }

  private class Recording : TokenProvider {
    var lastHash = ""
    override fun request(requestHashB64: String): String { lastHash = requestHashB64; return "tok" }
  }

  @Test fun unsupportedDeviceCarriesUnverifiedMarker() {
    var purpose = ""
    var prepared = false
    val s = RequestSigner(
      fetchNonce = { purpose = it; "n1" },
      tokens = IntegrityTokens { prepared = true; Recording() },
      isSupported = { false },
      encode = enc,
    )
    s.attest()
    val h = s.sign("POST", "/x", ByteArray(0))
    assertEquals(mapOf("X-Attest-Platform" to "unverified", "X-Attest-Nonce" to "n1"), h)
    assertEquals("assert", purpose)
    assertFalse(prepared)
  }

  @Test fun supportedDeviceSendsAndroidTokenWithClientHash() {
    val p = Recording()
    val s = RequestSigner({ "n2" }, IntegrityTokens { p }, { true }, enc)
    val h = s.sign("post", "/t?a=1", "body".toByteArray())
    assertEquals("android", h["X-Attest-Platform"])
    assertEquals("n2", h["X-Attest-Nonce"])
    assertEquals("tok", h["X-Attest-Token"])
    val expected = enc(AttestHashing.clientHash("POST", "/t?a=1", "n2", "body".toByteArray()))
    assertEquals(expected, p.lastHash)
  }

  @Test fun integrityFailureNeverFallsBackToUnverified() {
    val bad = object : TokenProvider {
      override fun request(requestHashB64: String): String = throw TokenProviderException(-3)
    }
    val s = RequestSigner({ "n" }, IntegrityTokens { bad }, { true }, enc)
    try { s.sign("GET", "/", ByteArray(0)); fail() } catch (e: AttestException) {
      assertEquals("E_INTEGRITY_-3", e.code)
    }
  }
}
