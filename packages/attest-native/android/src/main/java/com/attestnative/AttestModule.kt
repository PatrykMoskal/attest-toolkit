package com.attestnative

import android.content.pm.ApplicationInfo
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.tasks.Tasks
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.StandardIntegrityManager
import com.google.android.play.core.integrity.StandardIntegrityException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.ExecutionException

@ReactModule(name = AttestModule.NAME)
class AttestModule(reactContext: ReactApplicationContext) :
  NativeAttestSpec(reactContext) {

  private class State(
    val mode: MockGate.Mode,
    val challenges: ChallengeClient,
    val signer: RequestSigner?,
  )

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  @Volatile private var state: State? = null

  override fun getName(): String = NAME

  private fun reject(promise: Promise, e: Throwable) {
    val code = if (e is AttestException) e.code else "E_ATTEST_REJECTED"
    // Fixed message: never e.message (it can contain URLs).
    promise.reject(code, code)
  }

  private fun playServicesAvailable(): Boolean =
    GoogleApiAvailability.getInstance()
      .isGooglePlayServicesAvailable(reactApplicationContext) == ConnectionResult.SUCCESS

  override fun configure(options: ReadableMap, promise: Promise) {
    try {
      val baseUrl = if (options.hasKey("baseUrl")) options.getString("baseUrl") else null
      if (baseUrl.isNullOrEmpty()) throw AttestException("E_NOT_CONFIGURED")
      val debuggable =
        (reactApplicationContext.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
      val mode = MockGate.resolve(
        if (options.hasKey("mode")) options.getString("mode") else null,
        debuggable,
      )
      val challenges = ChallengeClient(baseUrl)
      var signer: RequestSigner? = null
      if (mode == MockGate.Mode.REAL) {
        val number = (if (options.hasKey("androidCloudProjectNumber")) {
          options.getString("androidCloudProjectNumber")
        } else {
          null
        })?.trim()?.toLongOrNull()
        if (number == null || number <= 0) throw AttestException("E_NOT_CONFIGURED")
        val tokens = IntegrityTokens { prepareProvider(number) }
        signer = RequestSigner(
          fetchNonce = { challenges.fetch(it) },
          tokens = tokens,
          isSupported = { playServicesAvailable() },
          encode = { Base64.encodeToString(it, Base64.NO_WRAP) },
        )
      }
      state = State(mode, challenges, signer)
      promise.resolve(null)
    } catch (e: Exception) {
      reject(promise, e)
    }
  }

  override fun isSupported(promise: Promise) {
    val s = state ?: return reject(promise, AttestException("E_NOT_CONFIGURED"))
    promise.resolve(if (s.mode == MockGate.Mode.MOCK) true else playServicesAvailable())
  }

  override fun attest(promise: Promise) {
    val s = state ?: return reject(promise, AttestException("E_NOT_CONFIGURED"))
    val signer = s.signer ?: return promise.resolve(null)
    scope.launch {
      try {
        signer.attest()
        promise.resolve(null)
      } catch (e: Exception) {
        reject(promise, e)
      }
    }
  }

  override fun resetKey(promise: Promise) {
    val s = state ?: return reject(promise, AttestException("E_NOT_CONFIGURED"))
    s.signer?.reset()
    promise.resolve(null)
  }

  override fun signRequest(req: ReadableMap, promise: Promise) {
    val s = state ?: return reject(promise, AttestException("E_NOT_CONFIGURED"))
    val method = req.getString("method")
    val path = req.getString("path")
    val body = try {
      Base64.decode(req.getString("body") ?: "", Base64.DEFAULT)
    } catch (e: IllegalArgumentException) {
      null
    }
    if (method == null || path == null || body == null) {
      return reject(promise, AttestException("E_NOT_CONFIGURED"))
    }
    scope.launch {
      try {
        val headers: Map<String, String> =
          if (s.mode == MockGate.Mode.MOCK) {
            mapOf(
              "X-Attest-Platform" to "android",
              "X-Attest-Nonce" to s.challenges.fetch("assert"),
              "X-Attest-Mock-Verdict" to MOCK_VERDICT,
            )
          } else {
            s.signer!!.sign(method, path, body)
          }
        val map: WritableMap = Arguments.createMap()
        for ((k, v) in headers) map.putString(k, v)
        promise.resolve(map)
      } catch (e: Exception) {
        reject(promise, e)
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
      reject(promise, AttestException("E_NOT_CONFIGURED"))
    }
  }

  /** Prepares the Standard API token provider and adapts it to [TokenProvider]. */
  private fun prepareProvider(cloudProjectNumber: Long): TokenProvider {
    try {
      val manager = IntegrityManagerFactory.createStandard(reactApplicationContext)
      val provider = Tasks.await(
        manager.prepareIntegrityToken(
          StandardIntegrityManager.PrepareIntegrityTokenRequest.builder()
            .setCloudProjectNumber(cloudProjectNumber)
            .build(),
        ),
      )
      return object : TokenProvider {
        override fun request(requestHashB64: String): String =
          try {
            Tasks.await(
              provider.request(
                StandardIntegrityManager.StandardIntegrityTokenRequest.builder()
                  .setRequestHash(requestHashB64)
                  .build(),
              ),
            ).token()
          } catch (e: ExecutionException) {
            throw mapProviderError(e)
          }
      }
    } catch (e: ExecutionException) {
      throw mapProviderError(e)
    }
  }

  private fun mapProviderError(e: ExecutionException): TokenProviderException {
    val cause = e.cause
    return if (cause is StandardIntegrityException) {
      TokenProviderException(cause.errorCode)
    } else {
      TokenProviderException(-100) // unknown failure inside Play Integrity
    }
  }

  companion object {
    const val NAME = "Attest"
    private const val MOCK_VERDICT =
      "{\"trusted\":true,\"platform\":\"android\",\"app\":\"genuine\",\"device\":\"strong\",\"risk\":\"low\",\"reasons\":[],\"raw\":{}}"
  }
}
