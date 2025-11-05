import type { ContentfulStatusCode } from 'hono/utils/http-status'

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
