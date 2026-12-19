import type { Redis } from 'ioredis';
import { logger } from '../../lib/logger';
import { companyChannelPattern, parseCompanyChannel } from '../../lib/roomNames';
import { realtimeEnvelopeSchema } from '../../types/envelopes';
import type { RealtimeDispatcher } from './dispatcher';

const SEEN_TTL_MS = 60_000;
const SEEN_MAX_ENTRIES = 5_000;

export class RealtimeBus {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly subscriber: Redis,
    private readonly dispatcher: RealtimeDispatcher,
  ) {}

  async start(): Promise<void> {
    this.subscriber.on('pmessage', this.handleMessage);
    await this.subscriber.psubscribe(companyChannelPattern());
    logger.info({ pattern: companyChannelPattern() }, 'Subscribed to realtime channels');
  }

  stop(): void {
    this.subscriber.off('pmessage', this.handleMessage);
  }

  private readonly handleMessage = (
    _pattern: string,
    channel: string,
    raw: string,
  ): void => {
    try {
      const channelCompanyId = parseCompanyChannel(channel);

      if (channelCompanyId === null) {
        logger.warn({ channel }, 'Ignoring realtime message from unknown channel');
        return;
      }

      const parsed = realtimeEnvelopeSchema.safeParse(JSON.parse(raw) as unknown);

      if (!parsed.success) {
        logger.warn(
          { channel, issues: parsed.error.issues },
          'Dropping malformed realtime envelope',
        );
        return;
      }

      const envelope = parsed.data;

      if (envelope.companyId !== channelCompanyId) {
        logger.error(
          {
            channel,
            channelCompanyId,
            envelopeCompanyId: envelope.companyId,
            eventId: envelope.eventId,
          },
          'Rejected cross-tenant realtime envelope',
        );
        return;
      }

      if (!this.markSeen(envelope.eventId)) {
        logger.debug({ eventId: envelope.eventId }, 'Skipping duplicate realtime envelope');
        return;
      }

      this.dispatcher.dispatch(envelope);
    } catch (error) {
      logger.error({ err: error, channel }, 'Failed to process realtime envelope');
    }
  };

  private markSeen(eventId: string): boolean {
    const now = Date.now();

    if (this.seen.has(eventId)) {
      return false;
    }

    this.seen.set(eventId, now);

    if (this.seen.size > SEEN_MAX_ENTRIES) {
      for (const [id, seenAt] of this.seen) {
        if (now - seenAt > SEEN_TTL_MS) {
          this.seen.delete(id);
        }
      }
    }

    return true;
  }
}
