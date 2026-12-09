// A nonce hash is stored with EXPIRE = 2 x ttl and a "ttl" field (seconds).
// The first ttl seconds are the live window. The last ttl seconds are a
// tombstone: the key still exists and reports "expired" (or "reused").

// KEYS[1] = nonce hash, ARGV[1] = purpose.
// A purpose mismatch returns "unknown" and leaves the nonce unused (K9).
// PTTL -1 (no expiry) and -2 (gone) count as expired, never as live.
export const CONSUME_NONCE_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return "unknown"
end
if redis.call("HGET", key, "purpose") ~= ARGV[1] then
  return "unknown"
end
local used = redis.call("HGET", key, "used")
if used == "1" then
  return "reused"
end
local pttl = redis.call("PTTL", key)
local ttlMs = (tonumber(redis.call("HGET", key, "ttl")) or 0) * 1000
if pttl < 0 or pttl <= ttlMs then
  return "expired"
end
redis.call("HSET", key, "used", "1")
return "ok"
`;

// KEYS[1] = key hash, ARGV[1] = key TTL in seconds (0 = no expiry),
// ARGV[2..] = field/value pairs. Never overwrites (K11).
// Returns 1 when created, 0 when the key already exists.
export const SAVE_KEY_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 1 then
  return 0
end
local ttl = tonumber(ARGV[1])
redis.call("HSET", key, unpack(ARGV, 2))
if ttl > 0 then
  redis.call("EXPIRE", key, ttl)
end
return 1
`;

// KEYS[1] = key hash, ARGV[1] = next counter, ARGV[2] = key TTL in seconds
// (0 = no expiry; a positive value refreshes the expiry). counter = max(stored, next) (K10).
// Returns 0 when the key does not exist, else 1.
export const ADVANCE_COUNTER_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
  return 0
end
local current = tonumber(redis.call("HGET", key, "counter")) or 0
local next = tonumber(ARGV[1])
if next > current then
  redis.call("HSET", key, "counter", next)
end
local ttl = tonumber(ARGV[2])
if ttl > 0 then
  redis.call("EXPIRE", key, ttl)
end
return 1
`;

// KEYS[1] = counter, ARGV[1] = limit, ARGV[2] = window seconds.
// INCR, then EXPIRE only when the key has no expiry (TTL < 0): the window starts
// at the first hit and is never extended. A key left without a TTL is repaired
// on the next hit. No EXPIRE option (NX needs Redis 7), so older servers work.
// Returns 1 when allowed, 0 when over the limit.
export const RATE_HIT_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if redis.call("TTL", KEYS[1]) < 0 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[2]))
end
if count > tonumber(ARGV[1]) then
  return 0
end
return 1
`;
