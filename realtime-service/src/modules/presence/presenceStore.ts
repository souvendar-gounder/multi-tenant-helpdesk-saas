import type { Redis } from 'ioredis';
import { env } from '../../config/env';
import {
  parsePresenceOnlineKey,
  presenceCountKey,
  presenceCountPrefix,
  presenceOnlineKey,
  presenceOnlinePattern,
} from '../../lib/roomNames';

export interface PresenceHeartbeat {
  count: number;
  wasMissing: boolean;
}

export interface PresenceSweepResult {
  companyId: number;
  userIds: number[];
}

function toNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function toNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item: unknown) => toNumber(item, 0))
    .filter((item: number) => item > 0);
}

const CONNECT_SCRIPT = `
local countKey = KEYS[1]
local onlineKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local score = tonumber(ARGV[2])
local member = ARGV[3]

local count = redis.call('INCR', countKey)
redis.call('PEXPIRE', countKey, ttl)
redis.call('ZADD', onlineKey, score, member)

return count
`;

const DISCONNECT_SCRIPT = `
local countKey = KEYS[1]
local onlineKey = KEYS[2]
local member = ARGV[1]

local current = tonumber(redis.call('GET', countKey) or '0')

if current <= 1 then
  redis.call('DEL', countKey)
  redis.call('ZREM', onlineKey, member)
  return 0
end

redis.call('DECR', countKey)
return current - 1
`;

const HEARTBEAT_SCRIPT = `
local countKey = KEYS[1]
local onlineKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local score = tonumber(ARGV[2])
local member = ARGV[3]

local current = tonumber(redis.call('GET', countKey) or '0')

if current <= 0 then
  redis.call('SET', countKey, 1, 'PX', ttl)
  redis.call('ZADD', onlineKey, score, member)
  return { 1, 1 }
end

redis.call('PEXPIRE', countKey, ttl)
redis.call('ZADD', onlineKey, score, member)

return { current, 0 }
`;

const SWEEP_COMPANY_SCRIPT = `
local onlineKey = KEYS[1]
local threshold = ARGV[1]
local countPrefix = ARGV[2]

local stale = redis.call('ZRANGEBYSCORE', onlineKey, '-inf', threshold)
local removed = {}

for _, member in ipairs(stale) do
  local countKey = countPrefix .. member

  if redis.call('EXISTS', countKey) == 0 then
    redis.call('ZREM', onlineKey, member)
    table.insert(removed, member)
  end
end

return removed
`;

const SNAPSHOT_SCRIPT = `
local onlineKey = KEYS[1]
local countPrefix = ARGV[1]

local members = redis.call('ZRANGE', onlineKey, 0, -1)
local online = {}

for _, member in ipairs(members) do
  local countKey = countPrefix .. member

  if redis.call('EXISTS', countKey) == 1 then
    table.insert(online, member)
  end
end

return online
`;

export class PresenceStore {
  constructor(private readonly redis: Redis) {}

  async connect(companyId: number, userId: number): Promise<number> {
    const result = await this.redis.eval(
      CONNECT_SCRIPT,
      2,
      presenceCountKey(companyId, userId),
      presenceOnlineKey(companyId),
      env.PRESENCE_TTL_MS,
      Date.now(),
      String(userId),
    );

    return toNumber(result, 1);
  }

  async disconnect(companyId: number, userId: number): Promise<number> {
    const result = await this.redis.eval(
      DISCONNECT_SCRIPT,
      2,
      presenceCountKey(companyId, userId),
      presenceOnlineKey(companyId),
      String(userId),
    );

    return toNumber(result, 0);
  }

  async heartbeat(companyId: number, userId: number): Promise<PresenceHeartbeat> {
    const result = await this.redis.eval(
      HEARTBEAT_SCRIPT,
      2,
      presenceCountKey(companyId, userId),
      presenceOnlineKey(companyId),
      env.PRESENCE_TTL_MS,
      Date.now(),
      String(userId),
    );

    if (!Array.isArray(result)) {
      return { count: 0, wasMissing: true };
    }

    const count = toNumber(result[0], 0);
    const wasMissing = toNumber(result[1], 0) === 1;

    return { count, wasMissing };
  }

  async snapshot(companyId: number): Promise<number[]> {
    const result = await this.redis.eval(
      SNAPSHOT_SCRIPT,
      1,
      presenceOnlineKey(companyId),
      presenceCountPrefix(companyId),
    );

    return toNumberArray(result);
  }

  async sweepCompany(companyId: number): Promise<number[]> {
    const result = await this.redis.eval(
      SWEEP_COMPANY_SCRIPT,
      1,
      presenceOnlineKey(companyId),
      Date.now() - env.PRESENCE_TTL_MS,
      presenceCountPrefix(companyId),
    );

    return toNumberArray(result);
  }

  async sweepAll(): Promise<PresenceSweepResult[]> {
    const results: PresenceSweepResult[] = [];
    let cursor = '0';

    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        presenceOnlinePattern(),
        'COUNT',
        100,
      );

      cursor = nextCursor;

      for (const key of keys) {
        const companyId = parsePresenceOnlineKey(key);

        if (companyId === null) {
          continue;
        }

        const userIds = await this.sweepCompany(companyId);

        if (userIds.length > 0) {
          results.push({ companyId, userIds });
        }
      }
    } while (cursor !== '0');

    return results;
  }
}
