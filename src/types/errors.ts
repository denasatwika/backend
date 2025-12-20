import type { ContentfulStatusCode } from 'hono/utils/http-status'

export class AppError extends Error {
  public readonly statusCode: ContentfulStatusCode;
  public readonly errorCode: string;
  public readonly isOperational: boolean;

  constructor(message: string, statusCode: ContentfulStatusCode = 500, errorCode = 'INTERNAL_ERROR') {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class DomainError extends Error {
  constructor(message: string, readonly status: ContentfulStatusCode = 400) {
    super(message)
    this.name = 'DomainError'
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, readonly details?: Record<string, unknown>) {
    super(message, 422)
    this.name = 'ValidationError'
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string) {
    super(message, 404)
    this.name = 'NotFoundError'
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Unauthorized') {
    super(message, 401)
    this.name = 'UnauthorizedError'
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'Forbidden') {
    super(message, 403)
    this.name = 'ForbiddenError'
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource already exists', public readonly field?: string) {
    super(message, 409, 'CONFLICT');
  }
}

export class ForeignKeyError extends AppError {
  constructor(message = 'Referenced resource does not exist', public readonly constraint?: string) {
    super(message, 400, 'FOREIGN_KEY_VIOLATION');
  }
}

export class DatabaseError extends AppError {
  constructor(message = 'Database operation failed', public readonly originalError?: unknown) {
    super(message, 500, 'DATABASE_ERROR');
  }
}

export function getPostgresErrorCode(error: any): string | null {
  if (error?.code) return error.code;
  if (error?.cause?.code) return error.cause.code;
  return null;
}

export function getPostgresConstraint(error: any): string | null {
  if (error?.constraint) return error.constraint;
  if (error?.cause?.constraint) return error.cause.constraint;
  return null;
}