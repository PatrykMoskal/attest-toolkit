package com.attestnative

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
      throw AttestException("E_INTEGRITY_${e.code}")
    }
  }

  private fun provider(): TokenProvider {
    synchronized(this) {
      provider?.let { return it }
    }
    // Prepare outside the lock; a racing prepare is harmless (the last one wins).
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
    /** StandardIntegrityException.INTEGRITY_TOKEN_PROVIDER_INVALID */
    const val PROVIDER_INVALID = -25
  }
}
