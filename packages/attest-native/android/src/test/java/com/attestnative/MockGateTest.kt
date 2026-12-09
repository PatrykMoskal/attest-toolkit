package com.attestnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class MockGateTest {
  private fun code(mode: String?, dbg: Boolean): String {
    try { MockGate.resolve(mode, dbg) } catch (e: AttestException) { return e.code }
    fail("no AttestException")
    return ""
  }

  @Test fun mockRejectedWhenNotDebuggable() {
    assertFalse(MockGate.allowed(false))
    assertEquals("E_UNSUPPORTED", code("mock", false))
  }

  @Test fun mockAllowedWhenDebuggable() {
    assertTrue(MockGate.allowed(true))
    assertEquals(MockGate.Mode.MOCK, MockGate.resolve("mock", true))
  }

  @Test fun realAlwaysAllowedAndUnknownRejected() {
    assertEquals(MockGate.Mode.REAL, MockGate.resolve("real", false))
    assertEquals("E_NOT_CONFIGURED", code("fake", true))
    assertEquals("E_NOT_CONFIGURED", code(null, true))
  }
}
