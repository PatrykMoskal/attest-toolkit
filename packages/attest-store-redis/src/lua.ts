export const CONSUME_NONCE_SCRIPT = `
local key = KEYS[1]
if redis.call("EXISTS", key) == 0 then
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

export const COMPARE_AND_SET_COUNTER_SCRIPT = `
local key = KEYS[1]
local expectedMax = tonumber(ARGV[1])
local next = tonumber(ARGV[2])
if redis.call("EXISTS", key) == 0 then
  return 0
end
local current = tonumber(redis.call("HGET", key, "counter"))
if current == nil then
  return 0
end
if current > expectedMax then
  return 0
end
if next <= current then
  return 0
end
redis.call("HSET", key, "counter", next)
return 1
`;