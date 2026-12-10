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

  private class FakeConn(
    url: java.net.URL,
    val onStatus: () -> Int,
    val onBody: () -> String = { """{"nonce":"nn"}""" },
  ) : java.net.HttpURLConnection(url) {
    override fun disconnect() {}
    override fun usingProxy() = false
    override fun connect() {}
    override fun getResponseCode(): Int = onStatus()
    override fun getInputStream(): java.io.InputStream =
      java.io.ByteArrayInputStream(onBody().toByteArray())
  }

  private fun seam(vararg steps: (java.net.URL) -> FakeConn): Pair<ChallengeClient, java.util.concurrent.atomic.AtomicInteger> {
    val n = java.util.concurrent.atomic.AtomicInteger()
    val c = ChallengeClient("http://h/v1", 100, { url -> steps[minOf(n.getAndIncrement(), steps.size - 1)](url) })
    return c to n
  }

  private fun io(): (java.net.URL) -> FakeConn = { FakeConn(it, { throw java.io.IOException("x") }) }
  private fun ok(): (java.net.URL) -> FakeConn = { FakeConn(it, { 200 }) }

  @Test fun twoIoFailuresMeanExactlyTwoAttempts() {
    val (c, n) = seam(io(), io(), ok())
    assertEquals("E_NONCE_TIMEOUT", code { c.fetch("assert") })
    assertEquals(2, n.get())
  }

  @Test fun ioThenSuccessIsExactlyTwoAttempts() {
    val (c, n) = seam(io(), ok())
    assertEquals("nn", c.fetch("assert"))
    assertEquals(2, n.get())
  }

  @Test fun timeoutIsRetriedLikeAnyIoException() {
    val t: (java.net.URL) -> FakeConn = { FakeConn(it, { throw java.net.SocketTimeoutException("t") }) }
    val (c, n) = seam(t, t, ok())
    assertEquals("E_NONCE_TIMEOUT", code { c.fetch("assert") })
    assertEquals(2, n.get())
  }

  @Test fun noRetryAfterStatusReceived() {
    val bodyFail: (java.net.URL) -> FakeConn = {
      object : java.net.HttpURLConnection(it) {
        override fun disconnect() {}
        override fun usingProxy() = false
        override fun connect() {}
        override fun getResponseCode() = 200
        override fun getInputStream(): java.io.InputStream = throw java.io.IOException("reset")
      }.let { _ -> FakeConn(it, { 200 }, { throw java.io.IOException("reset") }) }
    }
    val (c, n) = seam(bodyFail, ok())
    assertEquals("E_NONCE_HTTP_200", code { c.fetch("assert") })
    assertEquals(1, n.get())
  }

  @Test fun bodyTimeoutAfterStatusIsNonceTimeoutWithoutRetry() {
    val t: (java.net.URL) -> FakeConn = { FakeConn(it, { 200 }, { throw java.net.SocketTimeoutException("r") }) }
    val (c, n) = seam(t, ok())
    assertEquals("E_NONCE_TIMEOUT", code { c.fetch("assert") })
    assertEquals(1, n.get())
  }

  @Test fun nonHttpResponseIsNonceHttp0LikeIos() {
    val (c, n) = seam({ FakeConn(it, { -1 }) }, ok())
    assertEquals("E_NONCE_HTTP_0", code { c.fetch("assert") })
    assertEquals(1, n.get())
  }
}
