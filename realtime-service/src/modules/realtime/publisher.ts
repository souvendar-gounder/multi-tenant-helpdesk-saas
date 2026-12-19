import type { Redis } from 'ioredis';
import { companyChannel } from '../../lib/roomNames';
import { logger } from '../../lib/logger';
import type { RealtimeEnvelope } from '../../types/envelopes';

export async function publishEnvelope(redis: Redis, envelope: RealtimeEnvelope): Promise<void> {
  const channel = companyChannel(envelope.companyId);
  const receivers = await redis.publish(channel, JSON.stringify(envelope));

  logger.debug(
    {
      event: envelope.event,
      eventId: envelope.eventId,
      companyId: envelope.companyId,
      receivers,
    },
    'Published realtime envelope',
  );
}
