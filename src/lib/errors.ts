import type { ErrorCode } from '@/types';

/**
 * The single error hierarchy (Rules.md §10). Every thrown error in the codebase is one
 * of these, so every boundary can map an error to a typed code without guessing.
 */
export abstract class AppError extends Error {
  abstract readonly code: ErrorCode;
  /** Copy safe to show a user: never contains SQL, stack traces, prompts or model output. */
  abstract readonly publicMessage: string;
  readonly httpStatus: number = 500;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  readonly code = 'VALIDATION_FAILED' as const;
  override readonly httpStatus = 400;
  readonly publicMessage = 'Some of the submitted values are not valid.';
}

export class UnauthenticatedError extends AppError {
  readonly code = 'UNAUTHENTICATED' as const;
  override readonly httpStatus = 401;
  readonly publicMessage = 'Sign in to continue.';
}

export class ForbiddenError extends AppError {
  readonly code = 'FORBIDDEN' as const;
  override readonly httpStatus = 403;
  readonly publicMessage = 'Your role does not allow this action.';
}

export class NotFoundError extends AppError {
  readonly code = 'NOT_FOUND' as const;
  override readonly httpStatus = 404;
  readonly publicMessage = 'That record could not be found.';
}

export class ConflictError extends AppError {
  readonly code = 'CONFLICT' as const;
  override readonly httpStatus = 409;
  readonly publicMessage = 'That record already exists.';
}

export class RateLimitError extends AppError {
  readonly code = 'RATE_LIMITED' as const;
  override readonly httpStatus = 429;
  readonly publicMessage = 'Too many requests. Try again shortly.';
}

/** AI-tier failures. The variant decides which typed panel state the UI renders. */
export class AiError extends AppError {
  override readonly httpStatus = 503;
  readonly code: Extract<ErrorCode, 'AI_UNAVAILABLE' | 'AI_MALFORMED' | 'AI_UNGROUNDED'>;
  readonly publicMessage: string;

  constructor(
    code: Extract<ErrorCode, 'AI_UNAVAILABLE' | 'AI_MALFORMED' | 'AI_UNGROUNDED'>,
    message: string,
    publicMessage: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.code = code;
    this.publicMessage = publicMessage;
  }
}

/** The only error type `src/domain/**` may throw (Rules.md §10). */
export class DomainError extends AppError {
  readonly code = 'INTERNAL' as const;
  readonly publicMessage = 'A risk calculation could not be completed.';
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Maps any thrown value onto the closed code enum. Unknowns collapse to INTERNAL. */
export function toErrorCode(error: unknown): ErrorCode {
  return isAppError(error) ? error.code : 'INTERNAL';
}

/** Client-safe payload. Internal detail stays in the server log, never in the response. */
export function toPublicError(error: unknown): { code: ErrorCode; message: string } {
  if (isAppError(error)) {
    return { code: error.code, message: error.publicMessage };
  }
  return { code: 'INTERNAL', message: 'Something failed on our side.' };
}
