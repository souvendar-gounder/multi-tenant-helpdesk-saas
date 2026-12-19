import { ZodError } from 'zod';

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR'
  | 'TICKET_NOT_SUBSCRIBED'
  | 'COMPANY_REQUIRED'
  | 'CONFLICT';

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status: number = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export interface AckErrorShape {
  code: string;
  message: string;
  details?: unknown;
}

export function toAckError(error: unknown): AckErrorShape {
  if (error instanceof AppError) {
    const result: AckErrorShape = { code: error.code, message: error.message };

    if (error.details !== undefined) {
      result.details = error.details;
    }

    return result;
  }

  if (error instanceof ZodError) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'Invalid payload.',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }

  return { code: 'INTERNAL_ERROR', message: 'Unexpected error.' };
}
