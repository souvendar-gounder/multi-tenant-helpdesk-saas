import { randomUUID } from 'node:crypto';
import { env } from '../../config/env';
import { logger } from '../../lib/logger';
import type { PresenceEnvelope } from '../../types/envelopes';
import type { TypedSocket } from '../../types/events';
import type { PresenceStore } from './presenceStore';

export class PresenceService {
  private readonly heartbeatTimers = new Map<string, NodeJS.Timeout>();
  private readonly cleaned = new WeakSet<TypedSocket>();

  constructor(
    private readonly store: PresenceStore,
    private readonly publish: (envelope: PresenceEnvelope) => Promise<void>,
  ) {}

  async register(socket: TypedSocket): Promise<number[]> {
    const { companyId, userId } = socket.data.identity;
    const count = await this.store.connect(companyId, userId);

    if (count === 1) {
      await this.publishPresence(companyId, userId, 'online', count);
    }

    const timer = setInterval(() => {
      void this.refresh(socket);
    }, env.PRESENCE_HEARTBEAT_MS);

    timer.unref();
    this.heartbeatTimers.set(socket.id, timer);

    return this.store.snapshot(companyId);
  }

  async unregister(socket: TypedSocket): Promise<void> {
    if (this.cleaned.has(socket)) {
      return;
    }

    this.cleaned.add(socket);

    const timer = this.heartbeatTimers.get(socket.id);

    if (timer !== undefined) {
      clearInterval(timer);
      this.heartbeatTimers.delete(socket.id);
    }

    const { companyId, userId } = socket.data.identity;

    try {
      const remaining = await this.store.disconnect(companyId, userId);

      if (remaining === 0) {
        await this.publishPresence(companyId, userId, 'offline', 0);
      }
    } catch (error) {
      logger.warn({ err: error, userId, companyId }, 'Failed to clear presence on disconnect');
    }
  }

  async heartbeat(socket: TypedSocket): Promise<void> {
    await this.refresh(socket);
  }

  async sync(companyId: number): Promise<number[]> {
    return this.store.snapshot(companyId);
  }

  async sweep(): Promise<void> {
    const results = await this.store.sweepAll();

    for (const result of results) {
      for (const userId of result.userIds) {
        await this.publishPresence(result.companyId, userId, 'offline', 0);
      }
    }
  }

  private async refresh(socket: TypedSocket): Promise<void> {
    if (!socket.connected) {
      return;
    }

    const { companyId, userId } = socket.data.identity;

    try {
      const { count, wasMissing } = await this.store.heartbeat(companyId, userId);

      if (wasMissing) {
        await this.publishPresence(companyId, userId, 'online', count);
      }
    } catch (error) {
      logger.warn({ err: error, userId, companyId }, 'Presence heartbeat failed');
    }
  }

  private async publishPresence(
    companyId: number,
    userId: number,
    status: 'online' | 'offline',
    connections: number,
  ): Promise<void> {
    const now = new Date().toISOString();

    const envelope: PresenceEnvelope = {
      v: 1,
      event: 'presence.update',
      eventId: randomUUID(),
      companyId,
      actorId: userId,
      occurredAt: now,
      origin: env.INSTANCE_ID,
      payload: {
        userId,
        status,
        connections,
        updatedAt: now,
      },
    };

    await this.publish(envelope);
  }
}
