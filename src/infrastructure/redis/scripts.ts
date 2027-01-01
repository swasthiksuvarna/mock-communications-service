/**
 * Lua scripts give atomicity across API and worker replicas without distributed locks.
 * They touch keys of different entities, so they target a single primary (not Redis Cluster).
 */

// KEYS: call, history, activeByClient, rateByClient, active, recent, due, outbox, total, [idempotency]
// ARGV: id, maxConcurrent, maxCps, dueAt, event, channel, fingerprint, idempotencyTtlMs, ...hashFields
export const ADMIT = `
if KEYS[10] then
  local prior = redis.call('HMGET', KEYS[10], 'callId', 'fingerprint')
  if prior[1] then
    if prior[2] ~= ARGV[7] then return {'conflict'} end
    return {'duplicate', prior[1]}
  end
end

local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)

redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', now - 1000)
if redis.call('ZCARD', KEYS[4]) >= tonumber(ARGV[3]) then return {'rejected', 'cps'} end
if redis.call('SCARD', KEYS[3]) >= tonumber(ARGV[2]) then return {'rejected', 'concurrency'} end

redis.call('ZADD', KEYS[4], now, ARGV[1])
redis.call('PEXPIRE', KEYS[4], 2000)
redis.call('SADD', KEYS[3], ARGV[1])
redis.call('SADD', KEYS[5], ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[6], '-inf', now - 1000)
redis.call('ZADD', KEYS[6], now, ARGV[1])
redis.call('HSET', KEYS[1], unpack(ARGV, 9))
redis.call('RPUSH', KEYS[2], ARGV[5])
redis.call('ZADD', KEYS[7], ARGV[4], ARGV[1])
redis.call('ZADD', KEYS[8], 1, ARGV[1])
redis.call('INCR', KEYS[9])
if KEYS[10] then
  redis.call('HSET', KEYS[10], 'callId', ARGV[1], 'fingerprint', ARGV[7])
  redis.call('PEXPIRE', KEYS[10], ARGV[8])
end
redis.call('PUBLISH', ARGV[6], ARGV[5])
return {'admitted'}
`;

// KEYS: call, history, activeByClient, active, due, outbox
// ARGV: id, expected, next, version, updatedAt, dueAt, event, channel
export const TRANSITION = `
if redis.call('HGET', KEYS[1], 'status') ~= ARGV[2] then return 0 end
redis.call('HSET', KEYS[1], 'status', ARGV[3], 'version', ARGV[4], 'updatedAt', ARGV[5])
redis.call('RPUSH', KEYS[2], ARGV[7])
redis.call('ZADD', KEYS[6], ARGV[4], ARGV[1])
redis.call('ZADD', KEYS[5], ARGV[6], ARGV[1])
if ARGV[3] == 'COMPLETED' then
  redis.call('SREM', KEYS[3], ARGV[1])
  redis.call('SREM', KEYS[4], ARGV[1])
end
redis.call('PUBLISH', ARGV[8], ARGV[7])
return 1
`;

// KEYS: call, due, outbox, uploads
// ARGV: id, recordingKey, updatedAt
export const ATTACH_RECORDING = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
if redis.call('HSETNX', KEYS[1], 'recordingKey', ARGV[2]) == 0 then return 0 end
local version = redis.call('HINCRBY', KEYS[1], 'version', 1)
redis.call('HSET', KEYS[1], 'updatedAt', ARGV[3])
redis.call('ZADD', KEYS[3], version, ARGV[1])
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('INCR', KEYS[4])
return 1
`;

// KEYS: outbox, call, history
// ARGV: id, persistedVersion, retentionMs
export const ACKNOWLEDGE = `
if tonumber(redis.call('ZSCORE', KEYS[1], ARGV[1])) ~= tonumber(ARGV[2]) then return 0 end
redis.call('ZREM', KEYS[1], ARGV[1])
if redis.call('HGET', KEYS[2], 'status') == 'COMPLETED' and redis.call('HEXISTS', KEYS[2], 'recordingKey') == 1 then
  redis.call('PEXPIRE', KEYS[2], ARGV[3])
  redis.call('PEXPIRE', KEYS[3], ARGV[3])
end
return 1
`;
