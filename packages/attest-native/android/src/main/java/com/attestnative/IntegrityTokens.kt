package com.attestnative

import com.google.android.play.core.integrity.model.StandardIntegrityErrorCode
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeoutException

/** Provider failure carrying the Play Integrity `StandardIntegrityException.errorCode`. */
class TokenProviderException(val code: Int) : Exception("integrity error $code")

interface TokenProvider {
  @Throws(TokenProviderException::class)
  fun request(requestHashB64: String): String
}

/** Caches the prepared provider; one re-prepare and one retry on INTEGRITY_TOKEN_PROVIDER_INVALID. */
class IntegrityTokens(private val prepare: () -> TokenProvider) {
  private var provider: TokenProvider? = null

  /** Prepares the provider if there is none (idempotent). */
  fun warmUp() {
    provider()
  }

  fun reset() {
    synchronized(this) { provider = null }
  }

  fun token(requestHashB64: String): String {
    try {
      return provider().request(requestHashB64)
    } catch (e: TokenProviderException) {
      if (e.code != PROVIDER_INVALID) throw AttestException("E_INTEGRITY_${e.code}")
    }
    reset()
    try {
      return provider().request(requestHashB64)
    } catch (e: TokenProviderException) {
      // A provider that is invalid again must not stay cached: the next call prepares afresh.
      if (e.code == PROVIDER_INVALID) reset()
      throw AttestException("E_INTEGRITY_${e.code}")
    }
  }

  private fun provider(): TokenProvider {
    synchronized(this) {
      provider?.let { return it }
    }
    // Prepare outside the lock; a racing prepare is harmless (the first one cached wins).
    val p = try {
      prepare()
    } catch (e: TokenProviderException) {
      throw AttestException("E_INTEGRITY_${e.code}")
    }
    synchronized(this) {
      if (provider == null) provider = p
      return provider!!
    }
  }

  companion object {
    const val PROVIDER_INVALID = StandardIntegrityErrorCode.INTEGRITY_TOKEN_PROVIDER_INVALID
  }
}

/**
 * Runs a blocking Play call (a `Tasks.await` with a timeout) and maps its failures: a Play error code
 * (found by [codeOf]) gives [TokenProviderException]; a timeout or any other failure gives
 * E_ATTEST_REJECTED (never E_INTEGRITY_<n> for a non-Play failure).
 */
fun <T> awaitPlay(codeOf: (Throwable) -> Int?, block: () -> T): T =
  try {
    block()
  } catch (e: TokenProviderException) {
    throw e
  } catch (e: AttestException) {
    throw e
  } catch (e: TimeoutException) {
    throw AttestException("E_ATTEST_REJECTED")
  } catch (e: Exception) {
    val cause = if (e is ExecutionException) e.cause ?: e else e
    val code = codeOf(cause)
    if (code != null) throw TokenProviderException(code)
    throw AttestException("E_ATTEST_REJECTED")
  }
