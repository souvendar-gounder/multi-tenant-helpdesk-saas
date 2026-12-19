import { companyRoom, ticketAgentsRoom, ticketRoom } from '../../lib/roomNames';
import type {
  ChatMessageEnvelope,
  PresenceEnvelope,
  RealtimeEnvelope,
  TypingEnvelope,
} from '../../types/envelopes';
import type { TypedServer, TypingEvent } from '../../types/events';

function assertNever(value: never): never {
  throw new Error(`Unhandled realtime event: ${String(value)}`);
}

export class RealtimeDispatcher {
  constructor(private readonly io: TypedServer) {}

  dispatch(envelope: RealtimeEnvelope): void {
    switch (envelope.event) {
      case 'chat.message':
        this.dispatchChat(envelope);
        break;
      case 'ticket.typing':
        this.dispatchTyping(envelope);
        break;
      case 'presence.update':
        this.dispatchPresence(envelope);
        break;
      default:
        assertNever(envelope);
    }
  }

  private dispatchChat(envelope: ChatMessageEnvelope): void {
    const room = envelope.payload.message.isInternalNote
      ? ticketAgentsRoom(envelope.companyId, envelope.ticketId)
      : ticketRoom(envelope.companyId, envelope.ticketId);

    const target = this.io.to(room);

    if (envelope.actorSocketId !== undefined) {
      target.except(envelope.actorSocketId).emit('chat:message', envelope.payload.message);
      return;
    }

    target.emit('chat:message', envelope.payload.message);
  }

  private dispatchTyping(envelope: TypingEnvelope): void {
    const event: TypingEvent = {
      ticketId: envelope.ticketId,
      userId: envelope.payload.userId,
      userName: envelope.payload.userName,
      isTyping: envelope.payload.isTyping,
    };

    const target = this.io.to(ticketRoom(envelope.companyId, envelope.ticketId));

    if (envelope.actorSocketId !== undefined) {
      target.except(envelope.actorSocketId).emit('ticket:typing', event);
      return;
    }

    target.emit('ticket:typing', event);
  }

  private dispatchPresence(envelope: PresenceEnvelope): void {
    this.io.to(companyRoom(envelope.companyId)).emit('presence:update', envelope.payload);
  }
}
