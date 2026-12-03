package com.attestnative

import org.junit.Assert.assertEquals
import org.junit.Test
import org.json.JSONObject
import java.io.File

class AttestHashingTest {
  @Test
  fun runsSharedVectors() {
    val root = File(System.getenv("ATTEST_REPO_ROOT") ?: "../../..").canonicalFile
    val json = JSONObject(root.resolve("test-vectors/hashing.json").readText())
    val vectors = json.getJSONArray("vectors")
    assert(vectors.length() >= 20)
    for (i in 0 until vectors.length()) {
      val v = vectors.getJSONObject(i)
      val body = when (v.getString("bodyEncoding")) {
        "base64" -> java.util.Base64.getDecoder().decode(v.getString("body"))
        "hex" -> v.getString("body").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        else -> v.getString("body").toByteArray(Charsets.UTF_8)
      }
      val hex = AttestHashing.computeClientHashHex(
        v.getString("method"),
        v.getString("path"),
        v.getString("nonce"),
        body,
      )
      assertEquals(v.getString("id"), v.getString("expectedSha256Hex"), hex)
    }
  }
}