package com.attestnative

import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * Minimal HTTP stub on 127.0.0.1 with an ephemeral port. The Android unit-test classpath
 * (android.jar) hides com.sun.net.httpserver, so this uses a plain ServerSocket.
 * The handler gets (hit number from 1, request target) and writes to the socket; closing it drops the connection.
 */
class StubServer(private val handler: (hit: Int, target: String, out: Socket) -> Unit) {
  private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
  private val hits = AtomicInteger()
  val port: Int get() = socket.localPort
  val hitCount: Int get() = hits.get()

  init {
    thread(isDaemon = true) {
      while (!socket.isClosed) {
        val c = try { socket.accept() } catch (e: Exception) { break }
        thread(isDaemon = true) {
          try {
            val reader = c.getInputStream().bufferedReader()
            val target = reader.readLine().split(" ")[1]
            while (reader.readLine().orEmpty().isNotEmpty()) { /* skip headers */ }
            handler(hits.incrementAndGet(), target, c)
          } catch (e: Exception) {
          } finally {
            try { c.close() } catch (e: Exception) {}
          }
        }
      }
    }
  }

  fun stop() = socket.close()

  companion object {
    fun respond(c: Socket, status: Int, body: String = "") {
      val b = body.toByteArray()
      c.getOutputStream().write(
        ("HTTP/1.1 $status X\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n")
          .toByteArray() + b,
      )
      c.getOutputStream().flush()
    }
  }
}
