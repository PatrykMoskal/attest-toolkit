import type {
  AttestKeyRecord,
  AttestStore,
  ConsumeNonceResult,
  NoncePurpose,
} from "@attest-toolkit/core";

interface NonceEntry {
  expiresAt: number;
  /** The entry stays as an "expired" tombstone until this time (expiresAt + ttl). */
  evictAt: number;
  purpose: NoncePurpose;
  used: boolean;
}

export interface MemoryAttestStoreOptions {
  /** Cap on live nonces plus tombstones, a positive integer. Default 100 000. */
  maxNonces?: number;
  /** Interval of the sweep that removes finished tombstones, 1 to 2147483647 ms. Default 60 000. */
  sweepIntervalMs?: number;
}

/**
 * One process, development and tests only. Each method does its
 * check-and-set synchronously (no await in between), so it is atomic within
 * this process. Call `close()` to stop the sweep timer.
 */
export class MemoryAttestStore implements AttestStore {
  private nonces = new Map<string, NonceEntry>();
  private keys = new Map<string, AttestKeyRecord>();
  private readonly maxNonces: number;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(opts: MemoryAttestStoreOptions = {}) {
    const maxNonces = opts.maxNonces ?? 100_000;
    if (!Number.isInteger(maxNonces) || maxNonces <= 0) {
      throw new TypeError("maxNonces must be a positive integer");
    }
    const sweepIntervalMs = opts.sweepIntervalMs ?? 60_000;
    // setInterval turns a delay above 2^31 - 1 into 1 ms.
    if (
      !Number.isInteger(sweepIntervalMs) ||
      sweepIntervalMs <= 0 ||
      sweepIntervalMs > 2147483647
    ) {
      throw new TypeError("sweepIntervalMs must be an integer from 1 to 2147483647");
    }
    this.maxNonces = maxNonces;
    this.timer = setInterval(() => this.sweep(), sweepIntervalMs);
    this.timer.unref();
  }

  /** Number of stored nonces, live and tombstones. */
  get size(): number {
    return this.nonces.size;
  }

  close(): void {
    clearInterval(this.timer);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [nonce, entry] of this.nonces) {
      if (now > entry.evictAt) {
        this.nonces.delete(nonce);
      }
    }
  }

  async putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void> {
    if (!Number.isInteger(ttlSec) || ttlSec <= 0) {
      throw new TypeError("ttlSec must be a positive integer");
    }
    if (this.nonces.size >= this.maxNonces && !this.nonces.has(nonce)) {
      this.sweep();
      if (this.nonces.size >= this.maxNonces) {
        throw new Error("nonce store is full");
      }
    }
    const now = Date.now();
    this.nonces.set(nonce, {
      expiresAt: now + ttlSec * 1000,
      evictAt: now + 2 * ttlSec * 1000,
      purpose,
      used: false,
    });
  }

  async consumeNonce(nonce: string, purpose: NoncePurpose): Promise<ConsumeNonceResult> {
    const entry = this.nonces.get(nonce);
    if (!entry || entry.purpose !== purpose || Date.now() > entry.evictAt) {
      return "unknown";
    }
    if (entry.used) {
      return "reused";
    }
    if (Date.now() > entry.expiresAt) {
      return "expired";
    }
    entry.used = true;
    return "ok";
  }

  async saveKey(keyId: string, record: AttestKeyRecord): Promise<boolean> {
    if (this.keys.has(keyId)) {
      return false;
    }
    this.keys.set(keyId, { ...record });
    return true;
  }

  async getKey(keyId: string): Promise<AttestKeyRecord | null> {
    const entry = this.keys.get(keyId);
    return entry ? { ...entry } : null;
  }

  async advanceCounter(keyId: string, next: number): Promise<boolean> {
    const entry = this.keys.get(keyId);
    if (!entry) {
      return false;
    }
    entry.counter = Math.max(entry.counter, next);
    return true;
  }

  async deleteKey(keyId: string): Promise<void> {
    this.keys.delete(keyId);
  }

  async clear(): Promise<void> {
    this.nonces.clear();
    this.keys.clear();
  }
}
