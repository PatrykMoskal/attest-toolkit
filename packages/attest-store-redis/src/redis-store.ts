import type {
  AttestKeyRecord,
  AttestStore,
  ConsumeNonceResult,
  NoncePurpose,
} from "attest-core";
import type { Redis } from "ioredis";
import {
  ADVANCE_COUNTER_SCRIPT,
  CONSUME_NONCE_SCRIPT,
  SAVE_KEY_SCRIPT,
} from "./lua.js";

export class RedisAttestStore implements AttestStore {
  private readonly shas = new Map<string, string>();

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

  private async evalScript(
    script: string,
    key: string,
    args: string[],
  ): Promise<unknown> {
    let sha = this.shas.get(script);
    if (!sha) {
      sha = String(await this.redis.script("LOAD", script));
      this.shas.set(script, sha);
    }
    try {
      return await this.redis.evalsha(sha, 1, key, ...args);
    } catch (err) {
      // Redis restarted, failed over or ran SCRIPT FLUSH: EVAL runs the
      // script and puts it back in the cache under the same SHA.
      if (err instanceof Error && err.message.startsWith("NOSCRIPT")) {
        return this.redis.eval(script, 1, key, ...args);
      }
      throw err;
    }
  }

  async putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void> {
    const key = this.nonceKey(nonce);
    await this.redis
      .multi()
      .hset(key, { used: "0", purpose })
      .expire(key, ttlSec)
      .exec();
  }

  async consumeNonce(nonce: string, purpose: NoncePurpose): Promise<ConsumeNonceResult> {
    return (await this.evalScript(CONSUME_NONCE_SCRIPT, this.nonceKey(nonce), [
      purpose,
    ])) as ConsumeNonceResult;
  }

  async saveKey(keyId: string, record: AttestKeyRecord): Promise<boolean> {
    const fields: string[] = [
      "publicKey", record.publicKey,
      "counter", String(record.counter),
      "environment", record.environment,
      "createdAt", String(record.createdAt),
    ];
    if (record.validationCategory !== undefined) {
      fields.push("validationCategory", String(record.validationCategory));
    }
    const created = await this.evalScript(SAVE_KEY_SCRIPT, this.keyKey(keyId), fields);
    return created === 1;
  }

  async getKey(keyId: string): Promise<AttestKeyRecord | null> {
    const data = await this.redis.hgetall(this.keyKey(keyId));
    if (!data.publicKey) {
      return null;
    }
    const record: AttestKeyRecord = {
      publicKey: data.publicKey,
      counter: Number(data.counter ?? "0"),
      environment: data.environment === "development" ? "development" : "production",
      createdAt: Number(data.createdAt ?? "0"),
    };
    if (data.validationCategory !== undefined) {
      record.validationCategory = Number(data.validationCategory);
    }
    return record;
  }

  async advanceCounter(keyId: string, next: number): Promise<boolean> {
    const ok = await this.evalScript(ADVANCE_COUNTER_SCRIPT, this.keyKey(keyId), [
      String(next),
    ]);
    return ok === 1;
  }

  async deleteKey(keyId: string): Promise<void> {
    await this.redis.del(this.keyKey(keyId));
  }
}
