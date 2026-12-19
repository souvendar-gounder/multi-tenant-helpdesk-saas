import { createHash } from 'node:crypto';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { laravelRequest, UpstreamHttpError } from '../../lib/http';
import { logger } from '../../lib/logger';
import {
  laravelMeResponseSchema,
  type AuthIdentity,
  type PublicIdentity,
} from '../../types/auth';

interface CacheEntry {
  identity: AuthIdentity;
  expiresAt: number;
}

function normalizeToken(rawToken: string): string {
  return rawToken.replace(/^Bearer\s+/i, '').trim();
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export class AuthService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<AuthIdentity>>();

  async verify(rawToken: string): Promise<AuthIdentity> {
    const token = normalizeToken(rawToken);

    if (token.length === 0) {
      throw new AppError('UNAUTHORIZED', 'Missing bearer token.', 401);
    }

    const tokenHash = sha256(token);
    const cached = this.cache.get(tokenHash);

    if (cached !== undefined && cached.expiresAt > Date.now()) {
      return cached.identity;
    }

    const pending = this.inFlight.get(tokenHash);

    if (pending !== undefined) {
      return pending;
    }

    const request = this.fetchIdentity(token, tokenHash).finally(() => {
      this.inFlight.delete(tokenHash);
    });

    this.inFlight.set(tokenHash, request);

    return request;
  }

  toPublic(identity: AuthIdentity): PublicIdentity {
    return {
      id: identity.userId,
      name: identity.name,
      email: identity.email,
      avatar: identity.avatar,
      roles: identity.roles,
    };
  }

  invalidate(tokenHash: string): void {
    this.cache.delete(tokenHash);
  }

  prune(): void {
    const now = Date.now();

    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
  }

  private async fetchIdentity(token: string, tokenHash: string): Promise<AuthIdentity> {
    try {
      const payload = await laravelRequest<unknown>('/auth/me', { token });
      const parsed = laravelMeResponseSchema.safeParse(payload);

      if (!parsed.success) {
        logger.warn({ issues: parsed.error.issues }, 'Unexpected /auth/me payload');
        throw new AppError('UPSTREAM_ERROR', 'Invalid authentication response.', 502);
      }

      const user = parsed.data.data;

      if (user.company_id === null) {
        throw new AppError(
          'COMPANY_REQUIRED',
          'A company context is required for realtime access.',
          403,
        );
      }

      const identity: AuthIdentity = {
        userId: user.id,
        companyId: user.company_id,
        name: user.name,
        email: user.email,
        avatar: user.avatar ?? null,
        roles: user.roles ?? [],
        token,
        tokenHash,
      };

      this.cache.set(tokenHash, {
        identity,
        expiresAt: Date.now() + env.AUTH_CACHE_TTL_MS,
      });

      return identity;
    } catch (error) {
      if (error instanceof UpstreamHttpError && error.status === 401) {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired access token.', 401);
      }

      throw error;
    }
  }
}
