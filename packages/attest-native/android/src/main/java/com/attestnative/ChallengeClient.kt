package com.attestnative

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder

class ChallengeClient(baseUrl: String, private val timeoutMs: Int = 10_000) {
  private val base = baseUrl.trimEnd('/')

  /** GET {base}/attest/challenge?purpose=...; 2xx only; one retry on an IOException before any response. */
  fun fetch(purpose: String): String {
    val url = URL("$base/attest/challenge?purpose=${URLEncoder.encode(purpose, "UTF-8")}")
    var attempt = 0
    while (true) {
      try {
        return once(url)
      } catch (e: AttestException) {
        throw e
      } catch (e: SocketTimeoutException) {
        throw AttestException("E_NONCE_TIMEOUT")
      } catch (e: IOException) {
        if (attempt++ == 0) continue
        throw AttestException("E_NONCE_TIMEOUT")
      }
    }
  }

  private fun once(url: URL): String {
    val conn = url.openConnection() as HttpURLConnection
    try {
      conn.requestMethod = "GET"
      conn.connectTimeout = timeoutMs
      conn.readTimeout = timeoutMs
      conn.setRequestProperty("Accept", "application/json")
      val status = conn.responseCode
      if (status !in 200..299) throw AttestException("E_NONCE_HTTP_$status")
      val text = conn.inputStream.bufferedReader().use { it.readText() }
      val nonce = try {
        JSONObject(text).optString("nonce", "")
      } catch (e: org.json.JSONException) {
        ""
      }
      if (nonce.isEmpty()) throw AttestException("E_NONCE_HTTP_$status")
      return nonce
    } finally {
      conn.disconnect()
    }
  }
}
