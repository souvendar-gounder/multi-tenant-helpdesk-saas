import { z } from 'zod';
import { publicIdentitySchema } from './auth';

export const chatMessageSchema = z.object({
  id: z.number().int().positive(),
  ticketId: z.number().int().positive(),
  body: z.string(),
  isInternalNote: z.boolean(),
  attachments: z.array(z.string()).nullable(),
  user: publicIdentitySchema.nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  clientMessageId: z.string().optional(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const presenceUpdateSchema = z.object({
  userId: z.number().int().positive(),
  status: z.enum(['online', 'offline']),
  connections: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
});

export type PresenceUpdate = z.infer<typeof presenceUpdateSchema>;

export const typingPayloadSchema = z.object({
  userId: z.number().int().positive(),
  userName: z.string(),
  isTyping: z.boolean(),
});

export type TypingPayload = z.infer<typeof typingPayloadSchema>;

const envelopeBaseSchema = z.object({
  v: z.literal(1),
  eventId: z.string().min(1),
  companyId: z.number().int().positive(),
  actorId: z.number().int().positive().optional(),
  actorSocketId: z.string().min(1).optional(),
  occurredAt: z.string().datetime(),
  origin: z.string().min(1),
});

export const chatMessageEnvelopeSchema = envelopeBaseSchema.extend({
  event: z.literal('chat.message'),
  ticketId: z.number().int().positive(),
  payload: z.object({
    message: chatMessageSchema,
  }),
});

export const typingEnvelopeSchema = envelopeBaseSchema.extend({
  event: z.literal('ticket.typing'),
  ticketId: z.number().int().positive(),
  payload: typingPayloadSchema,
});

export const presenceEnvelopeSchema = envelopeBaseSchema.extend({
  event: z.literal('presence.update'),
  payload: presenceUpdateSchema,
});

export const realtimeEnvelopeSchema = z.discriminatedUnion('event', [
  chatMessageEnvelopeSchema,
  typingEnvelopeSchema,
  presenceEnvelopeSchema,
]);

export type ChatMessageEnvelope = z.infer<typeof chatMessageEnvelopeSchema>;
export type TypingEnvelope = z.infer<typeof typingEnvelopeSchema>;
export type PresenceEnvelope = z.infer<typeof presenceEnvelopeSchema>;
export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;
