package com.attestnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class IntegrityTokensTest {
  private class Fake(val results: MutableList<Any>) : TokenProvider {
    override fun request(requestHashB64: String): String {
      val r = results.removeAt(0)
      if (r is TokenProviderException) throw r
      return r as String
    }
  }

  private fun code(block: () -> Unit): String {
    try { block() } catch (e: AttestException) { return e.code }
    fail("no AttestException")
    return ""
  }

  @Test fun cachesProvider() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf("a", "b")) }
    assertEquals("a", t.token("h"))
    assertEquals("b", t.token("h"))
    assertEquals(1, prepares)
  }

  @Test fun providerInvalidPreparesOnceAndRetries() {
    var prepares = 0
    val t = IntegrityTokens {
      prepares++
      if (prepares == 1) Fake(mutableListOf(TokenProviderException(-25))) else Fake(mutableListOf("tok"))
    }
    assertEquals("tok", t.token("h"))
    assertEquals(2, prepares)
  }

  @Test fun secondProviderInvalidThrowsIntegrityCode() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf(TokenProviderException(-25))) }
    assertEquals("E_INTEGRITY_-25", code { t.token("h") })
    assertEquals(2, prepares)
  }

  @Test fun otherCodesAreNotRetried() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf(TokenProviderException(-3))) }
    assertEquals("E_INTEGRITY_-3", code { t.token("h") })
    assertEquals(1, prepares)
  }

  @Test fun prepareFailureMapsToIntegrityCode() {
    val t = IntegrityTokens { throw TokenProviderException(-9) }
    assertEquals("E_INTEGRITY_-9", code { t.warmUp() })
  }

  @Test fun resetDropsProvider() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf("a")) }
    t.warmUp(); t.warmUp()
    assertEquals(1, prepares)
    t.reset(); t.warmUp()
    assertEquals(2, prepares)
  }
}
