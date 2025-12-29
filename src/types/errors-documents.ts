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

export class ValidationError extends AppError {
  constructor(message: string = 'Validation failed', public readonly details?: Record<string, unknown>) {
    super(message, 422, 'VALIDATION_ERROR'); 
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = 'Resource', id?: string | number) {
    const message = id ? `${resource} with id ${id} not found` : `${resource} not found`;
    super(message, 404, 'NOT_FOUND');
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, 403, 'FORBIDDEN');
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