import Redis, { type RedisOptions } from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

export interface RedisClients {
  redis: Redis;
  subscriber: Redis;
}

export function createRedisClients(): RedisClients {
  const options: RedisOptions = {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    retryStrategy: (times: number): number => Math.min(times * 200, 2000),
  };

  const redis = new Redis(env.REDIS_URL, options);
  const subscriber = new Redis(env.REDIS_URL, options);

  redis.on('error', (error: Error) => {
    logger.error({ err: error }, 'Redis command client error');
  });

  subscriber.on('error', (error: Error) => {
    logger.error({ err: error }, 'Redis subscriber client error');
  });

  redis.on('ready', () => {
    logger.info('Redis command client ready');
  });

  subscriber.on('ready', () => {
    logger.info('Redis subscriber ready');
  });

  return { redis, subscriber };
}
