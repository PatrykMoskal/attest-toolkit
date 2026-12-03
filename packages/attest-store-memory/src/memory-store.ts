import type { AttestStore, ConsumeNonceResult } from "attest-core";

interface NonceEntry {
  expiresAt: number;
  used: boolean;
}

interface KeyEntry {
  publicKey: string;
  counter: number;
}

export class MemoryAttestStore implements AttestStore {
  private nonces = new Map<string, NonceEntry>();
  private keys = new Map<string, KeyEntry>();
  private nonceMutex = Promise.resolve();

  async putNonce(nonce: string, ttlSec: number): Promise<void> {
    this.nonces.set(nonce, {
      expiresAt: Date.now() + ttlSec * 1000,
      used: false,
    });
  }

  async consumeNonce(nonce: string): Promise<ConsumeNonceResult> {
    return this.runNonceExclusive(() => this.consumeNonceInner(nonce));
  }

  private async runNonceExclusive<T>(fn: () => T | Promise<T>): Promise<T> {
    const prev = this.nonceMutex;
    let release!: () => void;
    this.nonceMutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private consumeNonceInner(nonce: string): ConsumeNonceResult {
    const entry = this.nonces.get(nonce);
    if (!entry) {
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

  async saveKey(
    keyId: string,
    publicKey: string,
    counter: number,
  ): Promise<void> {
    this.keys.set(keyId, { publicKey, counter });
  }

  async getKey(
    keyId: string,
  ): Promise<{ publicKey: string; counter: number } | null> {
    const entry = this.keys.get(keyId);
    return entry ? { ...entry } : null;
  }

  async compareAndSetCounter(
    keyId: string,
    expectedMax: number,
    next: number,
  ): Promise<boolean> {
    const entry = this.keys.get(keyId);
    if (!entry) {
      return false;
    }
    if (entry.counter > expectedMax) {
      return false;
    }
    if (next <= entry.counter) {
      return false;
    }
    entry.counter = next;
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