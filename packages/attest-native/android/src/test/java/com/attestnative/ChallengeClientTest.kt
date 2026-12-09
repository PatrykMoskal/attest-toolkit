package com.attestnative

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

class ChallengeClientTest {
  private var server: StubServer? = null
  private fun start(h: (Int, String, java.net.Socket) -> Unit): String {
    val s = StubServer(h)
    server = s
    return "http://127.0.0.1:${s.port}/v1"
  }

  @After fun stop() { server?.stop() }

  private fun code(block: () -> Unit): String {
    try { block() } catch (e: AttestException) { return e.code }
    fail("no AttestException")
    return ""
  }

  @Test fun fetchSendsPurposeAndKeepsPrefix() {
    var seen = ""
    val base = start { _, t, c -> seen = t; StubServer.respond(c, 200, """{"nonce":"n-1","expiresAt":"x"}""") }
    assertEquals("n-1", ChallengeClient("$base/").fetch("assert"))
    assertEquals("/v1/attest/challenge?purpose=assert", seen)
  }

  @Test fun non2xxGivesNonceHttp() {
    val base = start { _, _, c -> StubServer.respond(c, 503) }
    assertEquals("E_NONCE_HTTP_503", code { ChallengeClient(base).fetch("assert") })
  }

  @Test fun timeoutGivesNonceTimeout() {
    val base = start { _, _, _ -> Thread.sleep(1500) }
    assertEquals("E_NONCE_TIMEOUT", code { ChallengeClient(base, 200).fetch("assert") })
  }

  @Test fun retriesOnceBeforeAnyResponse() {
    val base = start { hit, _, c ->
      if (hit == 1) c.close() else StubServer.respond(c, 200, """{"nonce":"n-2"}""")
    }
    assertEquals("n-2", ChallengeClient(base).fetch("attest"))
    assertEquals(2, server!!.hitCount)
  }

  @Test fun secondDropGivesNonceTimeout() {
    val base = start { _, _, c -> c.close() }
    assertEquals("E_NONCE_TIMEOUT", code { ChallengeClient(base).fetch("assert") })
    // HttpURLConnection may add its own silent retry, so only a lower bound is stable.
    org.junit.Assert.assertTrue(server!!.hitCount >= 2)
  }
}
