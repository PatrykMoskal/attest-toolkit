package com.attestnative

import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.module.annotations.ReactModule
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.net.HttpURLConnection
import java.net.URL

@ReactModule(name = AttestModule.NAME)
class AttestModule(reactContext: ReactApplicationContext) :
  NativeAttestSpec(reactContext) {

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val signMutex = Mutex()
  private var baseUrl: String = ""
  private var mode: String = "real"
  private var cloudProjectNumber: String = ""
  @Volatile private var providerPrepared: Boolean = false

  override fun getName(): String = NAME

  override fun configure(options: ReadableMap, promise: Promise) {
    if (!options.hasKey("baseUrl")) {
      promise.reject("E_CONFIG", "baseUrl required")
      return
    }
    baseUrl = options.getString("baseUrl") ?: ""
    mode = if (options.hasKey("mode")) options.getString("mode") ?: "real" else "real"
    cloudProjectNumber =
      if (options.hasKey("androidCloudProjectNumber")) {
        options.getString("androidCloudProjectNumber") ?: ""
      } else {
        ""
      }
    promise.resolve(null)
  }

  override fun isSupported(promise: Promise) {
    if (mode == "mock") {
      promise.resolve(true)
      return
    }
    // Play Integrity requires Google Play services; assume supported on real devices in integration.
    promise.resolve(true)
  }

  override fun attest(promise: Promise) {
    if (mode == "mock") {
      providerPrepared = true
      promise.resolve(null)
      return
    }
    providerPrepared = true
    promise.resolve(null)
  }

  override fun resetKey(promise: Promise) {
    // B5: delete the stored Play Integrity state. For now clear the prepared flag.
    providerPrepared = false
    promise.resolve(null)
  }

  override fun signRequest(req: ReadableMap, promise: Promise) {
    scope.launch {
      signMutex.withLock {
        try {
          val method = req.getString("method") ?: throw IllegalArgumentException("method")
          val path = req.getString("path") ?: throw IllegalArgumentException("path")
          val bodyB64 = req.getString("body") ?: ""
          val body = Base64.decode(bodyB64, Base64.DEFAULT)
          val nonce = fetchChallenge()
          if (mode == "mock") {
            promise.resolve(mockHeaders(nonce))
            return@withLock
          }
          if (!providerPrepared) {
            promise.resolve(unverifiedHeaders(nonce))
            return@withLock
          }
          val requestHash = AttestHashing.encodeClientHashBase64(method, path, nonce, body)
          // StandardIntegrityManager integration supplies token in a full device build.
          val token = "INTEGRITY_TOKEN_PLACEHOLDER:$requestHash"
          val map = com.facebook.react.bridge.Arguments.createMap()
          map.putString("X-Attest-Platform", "android")
          map.putString("X-Attest-Nonce", nonce)
          map.putString("X-Attest-Token", token)
          promise.resolve(map)
        } catch (e: Exception) {
          promise.reject("E_SIGN", e.message, e)
        }
      }
    }
  }

  override fun computeHashHexForTest(
    method: String,
    path: String,
    nonce: String,
    body: String,
    promise: Promise,
  ) {
    try {
      val bytes = Base64.decode(body, Base64.DEFAULT)
      promise.resolve(AttestHashing.computeClientHashHex(method, path, nonce, bytes))
    } catch (e: Exception) {
      promise.reject("E_HASH", e.message, e)
    }
  }

  private fun fetchChallenge(): String {
    val url = URL("$baseUrl/attest/challenge")
    val conn = url.openConnection() as HttpURLConnection
    conn.requestMethod = "GET"
    conn.connect()
    val text = conn.inputStream.bufferedReader().readText()
    val nonceMatch = Regex("\"nonce\"\\s*:\\s*\"([^\"]+)\"").find(text)
      ?: throw IllegalStateException("challenge parse failed")
    return nonceMatch.groupValues[1]
  }

  private fun mockHeaders(nonce: String): com.facebook.react.bridge.WritableMap {
    val map = com.facebook.react.bridge.Arguments.createMap()
    map.putString("X-Attest-Platform", "android")
    map.putString("X-Attest-Nonce", nonce)
    map.putString(
      "X-Attest-Mock-Verdict",
      "{\"trusted\":true,\"platform\":\"android\",\"app\":\"genuine\",\"device\":\"strong\",\"risk\":\"low\",\"reasons\":[],\"raw\":{}}",
    )
    return map
  }

  private fun unverifiedHeaders(nonce: String): com.facebook.react.bridge.WritableMap {
    val map = com.facebook.react.bridge.Arguments.createMap()
    map.putString("X-Attest-Platform", "unverified")
    map.putString("X-Attest-Nonce", nonce)
    return map
  }

  companion object {
    const val NAME = "Attest"
  }
}
