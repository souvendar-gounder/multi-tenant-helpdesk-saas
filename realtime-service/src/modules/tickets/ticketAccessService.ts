import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { laravelRequest, UpstreamHttpError } from '../../lib/http';
import type { AuthIdentity } from '../../types/auth';

export class TicketAccessService {
  private readonly cache = new Map<string, number>();

  async assertAccess(identity: AuthIdentity, ticketId: number): Promise<void> {
    const cacheKey = `${identity.companyId}:${identity.userId}:${ticketId}`;
    const cachedExpiry = this.cache.get(cacheKey);

    if (cachedExpiry !== undefined && cachedExpiry > Date.now()) {
      return;
    }

    try {
      await laravelRequest<unknown>(`/tickets/${ticketId}`, { token: identity.token });
      this.cache.set(cacheKey, Date.now() + env.TICKET_ACCESS_CACHE_TTL_MS);
    } catch (error) {
      if (error instanceof UpstreamHttpError) {
        if (error.status === 403 || error.status === 404) {
          throw new AppError('FORBIDDEN', 'You do not have access to this ticket.', 403);
        }

        if (error.status === 401) {
          throw new AppError('UNAUTHORIZED', 'Invalid or expired access token.', 401);
        }
      }

      throw error;
    }
  }

  prune(): void {
    const now = Date.now();

    for (const [key, expiresAt] of this.cache) {
      if (expiresAt <= now) {
        this.cache.delete(key);
      }
    }
  }
}
