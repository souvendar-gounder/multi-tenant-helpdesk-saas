import { z } from 'zod';

export const publicIdentitySchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  email: z.string().email(),
  avatar: z.string().nullable(),
  roles: z.array(z.string()),
});

export type PublicIdentity = z.infer<typeof publicIdentitySchema>;

export const laravelUserResourceSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    email: z.string().email(),
    avatar: z.string().nullable().optional(),
    is_online: z.boolean().optional(),
    company_id: z.number().int().positive().nullable(),
    roles: z.array(z.string()).optional(),
    company: z
      .object({
        id: z.number().int().positive(),
        name: z.string(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export const laravelMeResponseSchema = z
  .object({
    data: laravelUserResourceSchema,
  })
  .passthrough();

export const laravelMessageResourceSchema = z
  .object({
    id: z.number().int().positive(),
    ticket_id: z.number().int().positive(),
    body: z.string(),
    is_internal_note: z.boolean(),
    attachments: z.array(z.string()).nullable().optional(),
    user: laravelUserResourceSchema.nullable().optional(),
    created_at: z.string().nullable().optional(),
    updated_at: z.string().nullable().optional(),
  })
  .passthrough();

export const laravelMessageResponseSchema = z
  .object({
    data: laravelMessageResourceSchema,
  })
  .passthrough();

export type LaravelUserResource = z.infer<typeof laravelUserResourceSchema>;
export type LaravelMessageResource = z.infer<typeof laravelMessageResourceSchema>;

export interface AuthIdentity {
  userId: number;
  companyId: number;
  name: string;
  email: string;
  avatar: string | null;
  roles: string[];
  token: string;
  tokenHash: string;
}
