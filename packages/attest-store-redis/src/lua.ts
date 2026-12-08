// KEYS[1] = nonce hash, ARGV[1] = purpose.
// A purpose mismatch returns "unknown" and leaves the nonce unused (K9).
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
local ttl = redis.call("TTL", key)
if ttl == 0 or ttl == -2 then
  return "expired"
end
redis.call("HSET", key, "used", "1")
return "ok"
`;

// KEYS[1] = key hash, ARGV = field/value pairs. Never overwrites (K11).
// Returns 1 when created, 0 when the key already exists.
export const SAVE_KEY_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 1 then
  return 0
end
redis.call("HSET", key, unpack(ARGV))
return 1
`;

// KEYS[1] = key hash, ARGV[1] = next counter. counter = max(stored, next) (K10).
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
return 1
`;
