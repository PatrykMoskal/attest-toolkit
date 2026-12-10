package com.attestnative

/** A failure with a stable B6 code (SPEC §7.1). The message is the code: it never carries a URL. */
class AttestException(val code: String) : Exception(code)

/** Native `mode` handling. Mock is allowed only when the host app is debuggable (B7). */
object MockGate {
  enum class Mode { REAL, MOCK }

  fun allowed(isDebuggable: Boolean): Boolean = isDebuggable

  /** Unknown values are E_NOT_CONFIGURED; mock in a non-debuggable app is E_UNSUPPORTED. */
  fun resolve(mode: String?, isDebuggable: Boolean): Mode =
    when (mode) {
      "real" -> Mode.REAL
      "mock" -> if (allowed(isDebuggable)) Mode.MOCK else throw AttestException("E_UNSUPPORTED")
      else -> throw AttestException("E_NOT_CONFIGURED")
    }
}
