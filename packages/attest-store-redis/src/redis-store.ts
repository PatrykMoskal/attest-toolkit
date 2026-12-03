import type { AttestStore, ConsumeNonceResult } from "attest-core";
import type { Redis } from "ioredis";
import {
  COMPARE_AND_SET_COUNTER_SCRIPT,
  CONSUME_NONCE_SCRIPT,
} from "./lua.js";

export class RedisAttestStore implements AttestStore {
  private consumeSha?: string;
  private casSha?: string;

  constructor(
    private readonly redis: Redis,
    private readonly prefix = "attest:",
  ) {}

  private nonceKey(nonce: string): string {
    return `${this.prefix}nonce:${nonce}`;
  }

  private keyKey(keyId: string): string {
    return `${this.prefix}key:${keyId}`;
  }

  async putNonce(nonce: string, ttlSec: number): Promise<void> {
    const key = this.nonceKey(nonce);
    await this.redis
      .multi()
      .hset(key, "used", "0")
      .expire(key, ttlSec)
      .exec();
  }

  async consumeNonce(nonce: string): Promise<ConsumeNonceResult> {
    if (!this.consumeSha) {
      this.consumeSha = String(
        await this.redis.script("LOAD", CONSUME_NONCE_SCRIPT),
      );
    }
    const result = (await this.redis.evalsha(
      this.consumeSha,
      1,
      this.nonceKey(nonce),
    )) as string;
    return result as ConsumeNonceResult;
  }

  async saveKey(
    keyId: string,
    publicKey: string,
    counter: number,
  ): Promise<void> {
    await this.redis.hset(this.keyKey(keyId), {
      publicKey,
      counter: String(counter),
    });
  }

  async getKey(
    keyId: string,
  ): Promise<{ publicKey: string; counter: number } | null> {
    const data = await this.redis.hgetall(this.keyKey(keyId));
    if (!data.publicKey) {
      return null;
    }
    return {
      publicKey: data.publicKey,
      counter: Number(data.counter ?? "0"),
    };
  }

  async compareAndSetCounter(
    keyId: string,
    expectedMax: number,
    next: number,
  ): Promise<boolean> {
    if (!this.casSha) {
      this.casSha = String(
        await this.redis.script("LOAD", COMPARE_AND_SET_COUNTER_SCRIPT),
      );
    }
    const ok = (await this.redis.evalsha(
      this.casSha,
      1,
      this.keyKey(keyId),
      String(expectedMax),
      String(next),
    )) as number;
    return ok === 1;
  }

  async deleteKey(keyId: string): Promise<void> {
    await this.redis.del(this.keyKey(keyId));
  }
}