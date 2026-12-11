import type { IncomingMessage, ServerResponse } from "node:http";
import { ATTEST_HEADERS } from "@attest-toolkit/core";
import type { RequestHandler } from "express";
import { safeInvoke, type OnAttestError } from "./async-errors.js";
import { sendAttestError } from "./responses.js";
import type { AttestRequest } from "./types.js";

export const DEFAULT_BODY_TIMEOUT_MS = 10_000;
/** After 413, read and discard up to this many extra bytes so the client can read the response. */
const DRAIN_EXTRA_BYTES = 1_048_576;

/**
 * For a global `express.json({ verify: attestRawBodyVerify })`: keeps a copy
 * of the raw bytes so attest() can hash the body the parser consumed.
 */
export function attestRawBodyVerify(req: IncomingMessage, _res: ServerResponse, buf: Buffer): void {
  (req as AttestRequest).attestRawBody = new Uint8Array(buf);
}

/** The X-Attest-Platform value, or undefined when absent. */
export function platformHeader(req: IncomingMessage): string | undefined {
  const raw = req.headers[ATTEST_HEADERS.platform.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** K6: no proof is claimed, so the body is not hashed. */
export function claimsNoProof(req: IncomingMessage): boolean {
  const platform = platformHeader(req);
  return platform === undefined || platform === "unverified";
}

function assertLimit(name: string, value: number, min: "0" | ">0"): void {
  if (!Number.isFinite(value) || (min === "0" ? value < 0 : value <= 0)) {
    throw new TypeError(
      `rawBodyCapture: ${name} must be a finite number ${min === "0" ? ">= 0" : "> 0"}, got ${String(value)}`,
    );
  }
}

/**
 * K7: captures the raw request body for hashing (S11).
 * 415 for a non-identity Content-Encoding, 413 over `limitBytes`,
 * 408 when the body does not arrive within `timeoutMs`.
 */
export function rawBodyCapture(options: {
  limitBytes: number;
  timeoutMs: number;
  onError?: OnAttestError;
  /** K6: requests that need no body. Default: platform header absent or `unverified`. attest() widens it to unknown and unconfigured platforms. */
  skipCapture?: (req: IncomingMessage) => boolean;
}): RequestHandler {
  const { limitBytes, timeoutMs, onError, skipCapture = claimsNoProof } = options;
  assertLimit("limitBytes", limitBytes, "0");
  assertLimit("timeoutMs", timeoutMs, ">0");
  const drainCap = limitBytes + DRAIN_EXTRA_BYTES;

  return (req, res, next) => {
    const ar = req as AttestRequest;
    // 1. K7: the hash covers the bytes before content decoding. A global
    //    parser may already have inflated them, so this check comes first.
    const encoding = req.headers["content-encoding"];
    if (encoding !== undefined && encoding.trim().toLowerCase() !== "identity") {
      sendAttestError(res, 415, "unsupported_media_type");
      return;
    }
    // 2. A global parser with attestRawBodyVerify already kept the bytes.
    if (ar.attestRawBody !== undefined) {
      next();
      return;
    }
    // 3. K6: leave the stream for downstream parsers.
    if (skipCapture(req)) {
      next();
      return;
    }
    // 4. An upstream parser consumed the body: the proof gives HASH_MISMATCH.
    if (req.readableEnded) {
      next();
      return;
    }

    const chunks: Buffer[] = [];
    let size = 0;
    let overLimit = false;
    let done = false;

    const finishWith = (status: 408 | 413) => {
      done = true;
      cleanup();
      res.setHeader("Connection", "close");
      res.once("finish", () => req.destroy());
      sendAttestError(res, status, status === 413 ? "payload_too_large" : "request_timeout");
    };
    const timer = setTimeout(() => {
      if (!done) finishWith(overLimit ? 413 : 408);
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onStreamError);
      req.off("close", onClose);
      if (overLimit) {
        // Keep the socket readable until it is destroyed; never buffer.
        req.resume();
      }
    };
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (overLimit) {
        if (size > drainCap) finishWith(413);
        return;
      }
      if (size > limitBytes) {
        overLimit = true;
        chunks.length = 0;
        if (size > drainCap) finishWith(413);
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      if (overLimit) {
        finishWith(413);
        return;
      }
      done = true;
      cleanup();
      ar.attestRawBody = new Uint8Array(Buffer.concat(chunks));
      next();
    };
    const onStreamError = (err: Error) => {
      done = true;
      cleanup();
      // A client abort is not a server fault: nothing to report or answer.
      if (req.aborted || (err as NodeJS.ErrnoException).code === "ECONNRESET") return;
      safeInvoke(onError, err, { stage: "body", cause: "body_stream_error" });
      if (!res.headersSent && !res.destroyed) {
        sendAttestError(res, 400, "invalid_request");
      }
    };
    // Client abort: the socket is gone, nothing to answer, the handler never runs.
    const onClose = () => {
      if (done) return;
      done = true;
      cleanup();
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onStreamError);
    req.on("close", onClose);
  };
}
