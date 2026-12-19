import { env } from '../config/env';
import { AppError, type ErrorCode } from './errors';

interface LaravelRequestOptions {
  method?: 'GET' | 'POST';
  token: string;
  body?: unknown;
}

function mapStatusCode(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'UPSTREAM_ERROR' : 'VALIDATION_ERROR';
  }
}

export class UpstreamHttpError extends AppError {
  constructor(status: number, message: string, details?: unknown) {
    super(mapStatusCode(status), message, status, details);
    this.name = 'UpstreamHttpError';
  }
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function extractLaravelMessage(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const message = (payload as { message?: unknown }).message;

  if (typeof message === 'string' && message.trim().length > 0) {
    return message;
  }

  const errors = (payload as { errors?: unknown }).errors;

  if (typeof errors === 'object' && errors !== null) {
    for (const value of Object.values(errors)) {
      if (Array.isArray(value)) {
        const first = value[0];

        if (typeof first === 'string' && first.length > 0) {
          return first;
        }
      }
    }
  }

  return null;
}

export async function laravelRequest<T = unknown>(
  path: string,
  options: LaravelRequestOptions,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.LARAVEL_HTTP_TIMEOUT_MS);

  try {
    const base = env.LARAVEL_API_URL.replace(/\/+$/, '');
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${options.token}`,
    };

    const init: RequestInit = {
      method: options.method ?? 'GET',
      headers,
      signal: controller.signal,
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }

    const response = await fetch(`${base}${normalizedPath}`, init);
    const text = await response.text();
    const payload = text.length > 0 ? safeJsonParse(text) : null;

    if (!response.ok) {
      const message =
        extractLaravelMessage(payload) ?? `Laravel request failed with status ${response.status}.`;

      throw new UpstreamHttpError(response.status, message, payload);
    }

    return payload as T;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (error instanceof Error && error.name === 'AbortError') {
      throw new AppError('UPSTREAM_ERROR', 'Laravel API request timed out.', 504);
    }

    throw new AppError('UPSTREAM_ERROR', 'Laravel API request failed.', 502);
  } finally {
    clearTimeout(timeout);
  }
}
