package com.attestnative

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class AttestHashingTest {
  private fun repoRoot(): File {
    var dir: File? = File(System.getProperty("user.dir")).canonicalFile
    while (dir != null) {
      if (File(dir, "test-vectors/hashing.json").exists()) return dir
      dir = dir.parentFile
    }
    throw IllegalStateException("test-vectors not found")
  }

  @Test
  fun allHashVectors() {
    val json = JSONObject(File(repoRoot(), "test-vectors/hashing.json").readText())
    val vectors = json.getJSONArray("vectors")
    assertEquals(22, vectors.length())
    for (i in 0 until vectors.length()) {
      val v = vectors.getJSONObject(i)
      val body = when (v.getString("bodyEncoding")) {
        "base64" -> java.util.Base64.getDecoder().decode(v.getString("body"))
        "hex" -> v.getString("body").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
        else -> v.getString("body").toByteArray(Charsets.UTF_8)
      }
      val hex = AttestHashing.computeClientHashHex(
        v.getString("method"), v.getString("path"), v.getString("nonce"), body,
      )
      assertEquals(v.getString("id"), v.getString("expectedSha256Hex"), hex)
    }
  }
}
