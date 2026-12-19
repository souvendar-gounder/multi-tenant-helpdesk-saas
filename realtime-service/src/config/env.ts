import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SERVICE_NAME: z.string().min(1).default('realtime-service'),
  SERVICE_VERSION: z.string().min(1).default('1.0.0'),
  INSTANCE_ID: z.string().min(1).default(() => randomUUID()),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6379'),
  REDIS_KEY_PREFIX: z.string().min(1).default('realtime'),
  LARAVEL_API_URL: z.string().min(1).default('http://localhost:8000/api/v1'),
  LARAVEL_HTTP_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  SOCKET_PATH: z.string().min(1).default('/socket.io'),
  TRUST_PROXY: z.string().default('loopback'),
  AUTH_CACHE_TTL_MS: z.coerce.number().int().min(1000).default(30000),
  TICKET_ACCESS_CACHE_TTL_MS: z.coerce.number().int().min(1000).default(30000),
  PRESENCE_TTL_MS: z.coerce.number().int().min(5000).default(45000),
  PRESENCE_HEARTBEAT_MS: z.coerce.number().int().min(5000).default(15000),
  PRESENCE_SWEEP_INTERVAL_MS: z.coerce.number().int().min(5000).default(15000),
  CHAT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  TYPING_THROTTLE_MS: z.coerce.number().int().min(0).default(1500),
  TYPING_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(5000),
  MAX_MESSAGE_LENGTH: z.coerce.number().int().min(1).default(10000),
  MAX_TICKET_SUBSCRIPTIONS: z.coerce.number().int().min(1).default(50),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid realtime-service environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const values = parsed.data;

export const env = {
  ...values,
  corsOrigins: values.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
  isProduction: values.NODE_ENV === 'production',
} as const;

export type Env = typeof env;
