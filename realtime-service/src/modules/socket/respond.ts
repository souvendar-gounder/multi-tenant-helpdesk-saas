import { toAckError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { Ack } from '../../types/events';

interface RespondContext {
  event: string;
  socketId: string;
  userId: number;
}

export async function respond<T>(
  ack: Ack<T> | undefined,
  context: RespondContext,
  work: () => Promise<T>,
): Promise<void> {
  const reply = typeof ack === 'function' ? ack : undefined;

  try {
    const data = await work();
    reply?.({ ok: true, data });
  } catch (error) {
    const ackError = toAckError(error);
    const logPayload = {
      err: error,
      event: context.event,
      socketId: context.socketId,
      userId: context.userId,
      code: ackError.code,
    };

    if (ackError.code === 'INTERNAL_ERROR' || ackError.code === 'UPSTREAM_ERROR') {
      logger.error(logPayload, 'Socket handler failed');
    } else {
      logger.warn(logPayload, 'Socket handler rejected');
    }

    reply?.({ ok: false, error: ackError });
  }
}
