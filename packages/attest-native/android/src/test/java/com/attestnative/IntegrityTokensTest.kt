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
      if (prepares == 1) Fake(mutableListOf(TokenProviderException(IntegrityTokens.PROVIDER_INVALID))) else Fake(mutableListOf("tok"))
    }
    assertEquals("tok", t.token("h"))
    assertEquals(2, prepares)
  }

  @Test fun secondProviderInvalidThrowsIntegrityCode() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf(TokenProviderException(IntegrityTokens.PROVIDER_INVALID))) }
    assertEquals("E_INTEGRITY_-19", code { t.token("h") })
    assertEquals(2, prepares)
  }

  @Test fun providerInvalidConstantIsTheLibraryValue() {
    assertEquals(-19, IntegrityTokens.PROVIDER_INVALID)
  }

  @Test fun invalidAgainDropsCachedProvider() {
    var prepares = 0
    val t = IntegrityTokens {
      prepares++
      Fake(mutableListOf(TokenProviderException(IntegrityTokens.PROVIDER_INVALID)))
    }
    assertEquals("E_INTEGRITY_-19", code { t.token("h") })
    assertEquals(2, prepares)
    code { t.token("h") } // next call prepares again, not a stale cached provider
    assertEquals(4, prepares)
  }

  @Test fun otherCodesKeepCachedProvider() {
    var prepares = 0
    val t = IntegrityTokens { prepares++; Fake(mutableListOf(TokenProviderException(-3), "ok")) }
    assertEquals("E_INTEGRITY_-3", code { t.token("h") })
    assertEquals("ok", t.token("h"))
    assertEquals(1, prepares)
  }

  @Test fun awaitPlayMapsFailures() {
    val codeOf: (Throwable) -> Int? = { (it as? IllegalStateException)?.message?.toIntOrNull() }
    fun mapped(f: () -> String): Any = try { awaitPlay(codeOf, f) } catch (e: TokenProviderException) { e.code } catch (e: AttestException) { e.code }
    assertEquals(-7, mapped { throw java.util.concurrent.ExecutionException(IllegalStateException("-7")) })
    assertEquals("E_ATTEST_REJECTED", mapped { throw java.util.concurrent.TimeoutException() })
    assertEquals("E_ATTEST_REJECTED", mapped { throw java.util.concurrent.ExecutionException(RuntimeException("boom")) })
    assertEquals("E_ATTEST_REJECTED", mapped { throw RuntimeException("-100") })
    assertEquals("fine", mapped { "fine" })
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
