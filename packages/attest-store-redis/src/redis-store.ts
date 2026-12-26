import type {
  AttestKeyRecord,
  AttestStore,
  ConsumeNonceResult,
  NoncePurpose,
} from "@attest-toolkit/core";
import type { Redis } from "ioredis";
import { ADVANCE_COUNTER_SCRIPT, CONSUME_NONCE_SCRIPT, SAVE_KEY_SCRIPT } from "./lua.js";

export interface RedisAttestStoreOptions {
  /** Key prefix, must end with ":". Default "attest:". */
  prefix?: string;
  /** Expiry in seconds for key records (set on save, refreshed on advance). Default: none. */
  keyTtlSec?: number;
}

interface ScriptCommands {
  attestConsume(key: string, purpose: string): Promise<unknown>;
  attestSaveKey(key: string, ...args: string[]): Promise<unknown>;
  attestAdvance(key: string, next: string, keyTtlSec: string): Promise<unknown>;
}

/**
 * Redis-backed AttestStore.
 *
 * Cluster: keys are `${prefix}nonce:<n>` and `${prefix}key:<id>`. Each script
 * and each MULTI/EXEC touches exactly one key, so they stay atomic and valid on
 * Redis Cluster without a hash tag.
 *
 * Nonces live for 2 x ttl: the first ttl seconds are live, the next ttl seconds
 * are a tombstone that reports "expired" (or "reused").
 */
export class RedisAttestStore implements AttestStore {
  private readonly prefix: string;
  private readonly keyTtlSec: number;
  private readonly scripts: ScriptCommands;

  constructor(
    private readonly redis: Redis,
    opts: RedisAttestStoreOptions = {},
  ) {
    const prefix = opts.prefix ?? "attest:";
    if (!prefix.endsWith(":")) {
      throw new TypeError('prefix must end with ":"');
    }
    const keyTtlSec = opts.keyTtlSec ?? 0;
    if (opts.keyTtlSec !== undefined && !(Number.isInteger(keyTtlSec) && keyTtlSec > 0)) {
      throw new TypeError("keyTtlSec must be a positive integer");
    }
    this.prefix = prefix;
    this.keyTtlSec = keyTtlSec;
    redis.defineCommand("attestConsume", { numberOfKeys: 1, lua: CONSUME_NONCE_SCRIPT });
    redis.defineCommand("attestSaveKey", { numberOfKeys: 1, lua: SAVE_KEY_SCRIPT });
    redis.defineCommand("attestAdvance", { numberOfKeys: 1, lua: ADVANCE_COUNTER_SCRIPT });
    this.scripts = redis as unknown as ScriptCommands;
  }

  private nonceKey(nonce: string): string {
    return `${this.prefix}nonce:${nonce}`;
  }

  private keyKey(keyId: string): string {
    return `${this.prefix}key:${keyId}`;
  }

  async putNonce(nonce: string, ttlSec: number, purpose: NoncePurpose): Promise<void> {
    if (!Number.isInteger(ttlSec) || ttlSec <= 0) {
      throw new TypeError("ttlSec must be a positive integer");
    }
    const key = this.nonceKey(nonce);
    const results = await this.redis
      .multi()
      .hset(key, { used: "0", purpose, ttl: String(ttlSec) })
      .expire(key, ttlSec * 2) // live ttl + tombstone ttl
      .exec();
    if (!results) {
      throw new Error("Redis transaction aborted");
    }
    for (const [err] of results) {
      if (err) {
        throw err;
      }
    }
  }

  async consumeNonce(nonce: string, purpose: NoncePurpose): Promise<ConsumeNonceResult> {
    return (await this.scripts.attestConsume(this.nonceKey(nonce), purpose)) as ConsumeNonceResult;
  }

  async saveKey(keyId: string, record: AttestKeyRecord): Promise<boolean> {
    const fields: string[] = [
      String(this.keyTtlSec),
      "publicKey",
      record.publicKey,
      "counter",
      String(record.counter),
      "environment",
      record.environment,
      "createdAt",
      String(record.createdAt),
    ];
    if (record.validationCategory !== undefined) {
      fields.push("validationCategory", String(record.validationCategory));
    }
    const created = await this.scripts.attestSaveKey(this.keyKey(keyId), ...fields);
    return Number(created) === 1;
  }

  async getKey(keyId: string): Promise<AttestKeyRecord | null> {
    const data = await this.redis.hgetall(this.keyKey(keyId));
    const environment = data.environment;
    // Never guess: a damaged record is unknown, so the device re-attests.
    if (
      !data.publicKey ||
      (environment !== "development" && environment !== "production") ||
      !/^\d+$/.test(data.counter ?? "")
    ) {
      return null;
    }
    const record: AttestKeyRecord = {
      publicKey: data.publicKey,
      counter: Number(data.counter),
      environment,
      createdAt: Number(data.createdAt ?? "0"),
    };
    if (data.validationCategory !== undefined) {
      record.validationCategory = Number(data.validationCategory);
    }
    return record;
  }

  async advanceCounter(keyId: string, next: number): Promise<boolean> {
    const ok = await this.scripts.attestAdvance(
      this.keyKey(keyId),
      String(next),
      String(this.keyTtlSec),
    );
    return Number(ok) === 1;
  }

  async deleteKey(keyId: string): Promise<void> {
    await this.redis.del(this.keyKey(keyId));
  }
}
