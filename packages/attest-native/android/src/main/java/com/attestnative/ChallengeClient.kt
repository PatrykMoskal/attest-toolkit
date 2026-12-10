package com.attestnative

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder

class ChallengeClient(
  baseUrl: String,
  private val timeoutMs: Int = 10_000,
  private val open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
) {
  private val base = baseUrl.trimEnd('/')

  /**
   * GET {base}/attest/challenge?purpose=...; 2xx only. One retry on an IOException (a timeout
   * included; a challenge GET is safe to repeat) that happens before any response status; after a status no retry is made.
   */
  fun fetch(purpose: String): String {
    val url = URL("$base/attest/challenge?purpose=${URLEncoder.encode(purpose, "UTF-8")}")
    var attempt = 0
    while (true) {
      val status = IntArray(1)
      try {
        return once(url, status)
      } catch (e: AttestException) {
        throw e
      } catch (e: IOException) {
        if (status[0] != 0) {
          throw AttestException(
            if (e is SocketTimeoutException) "E_NONCE_TIMEOUT" else "E_NONCE_HTTP_${status[0]}",
          )
        }
        if (attempt++ == 0) continue
        throw AttestException("E_NONCE_TIMEOUT")
      }
    }
  }

  private fun once(url: URL, status: IntArray): String {
    val conn = open(url)
    try {
      conn.requestMethod = "GET"
      conn.useCaches = false
      conn.connectTimeout = timeoutMs
      conn.readTimeout = timeoutMs
      conn.setRequestProperty("Accept", "application/json")
      // getResponseCode() is -1 when the reply is not valid HTTP; iOS reports 0 there.
      val code = conn.responseCode.let { if (it < 100) 0 else it }
      status[0] = code
      if (code !in 200..299) throw AttestException("E_NONCE_HTTP_$code")
      val text = conn.inputStream.bufferedReader().use { it.readText() }
      val nonce = try {
        JSONObject(text).optString("nonce", "")
      } catch (e: org.json.JSONException) {
        ""
      }
      if (nonce.isEmpty()) throw AttestException("E_NONCE_HTTP_$code")
      return nonce
    } finally {
      conn.disconnect()
    }
  }
}
