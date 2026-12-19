import { env } from '../config/env';

const prefix = env.REDIS_KEY_PREFIX;

export function companyRoom(companyId: number): string {
  return `company:${companyId}`;
}

export function userRoom(companyId: number, userId: number): string {
  return `company:${companyId}:user:${userId}`;
}

export function ticketRoom(companyId: number, ticketId: number): string {
  return `company:${companyId}:ticket:${ticketId}`;
}

export function ticketAgentsRoom(companyId: number, ticketId: number): string {
  return `company:${companyId}:ticket:${ticketId}:agents`;
}

export function companyChannel(companyId: number): string {
  return `${prefix}:v1:company:${companyId}`;
}

export function companyChannelPattern(): string {
  return `${prefix}:v1:company:*`;
}

export function presenceCountKey(companyId: number, userId: number): string {
  return `${prefix}:presence:company:${companyId}:user:${userId}`;
}

export function presenceCountPrefix(companyId: number): string {
  return `${prefix}:presence:company:${companyId}:user:`;
}

export function presenceOnlineKey(companyId: number): string {
  return `${prefix}:presence:company:${companyId}:online`;
}

export function presenceOnlinePattern(): string {
  return `${prefix}:presence:company:*:online`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const companyChannelRegex = new RegExp(`^${escapeRegex(prefix)}:v1:company:(\\d+)$`);
const presenceOnlineRegex = new RegExp(`^${escapeRegex(prefix)}:presence:company:(\\d+):online$`);

export function parseCompanyChannel(channel: string): number | null {
  const match = companyChannelRegex.exec(channel);
  const raw = match?.[1];

  if (raw === undefined) {
    return null;
  }

  const companyId = Number(raw);
  return Number.isInteger(companyId) && companyId > 0 ? companyId : null;
}

export function parsePresenceOnlineKey(key: string): number | null {
  const match = presenceOnlineRegex.exec(key);
  const raw = match?.[1];

  if (raw === undefined) {
    return null;
  }

  const companyId = Number(raw);
  return Number.isInteger(companyId) && companyId > 0 ? companyId : null;
}
