import type {
  AttestKeyRecord,
  AttestStore,
  ConsumeNonceResult,
  NoncePurpose,
} from "attest-core";

interface NonceEntry {
  expiresAt: number;
  purpose: NoncePurpose;
  used: boolean;
}

/**
 * Single-process store for development and tests. Each method does its
 * check-and-set synchronously (no await in between), so it is atomic within
 * this process.
 */
export class MemoryAttestStore implements AttestStore {
  private nonces = new Map<string, NonceEntry>();
  private keys = new Map<string, AttestKeyRecord>();

  async putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void> {
    this.nonces.set(nonce, {
      expiresAt: Date.now() + ttlSec * 1000,
      purpose,
      used: false,
    });
  }

  async consumeNonce(nonce: string, purpose: NoncePurpose): Promise<ConsumeNonceResult> {
    const entry = this.nonces.get(nonce);
    if (!entry || entry.purpose !== purpose) {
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
