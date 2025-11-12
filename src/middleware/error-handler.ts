import type { Context } from 'hono'
import type { OpenAPIHono } from '@hono/zod-openapi'
import type { HTTPException } from 'hono/http-exception'
import { DomainError } from '../types/errors'
import type { AuthVariables } from '../types/hono'

const toJson = (message: string, extras?: Record<string, unknown>) => ({
  error: message,
  ...(extras ?? {}),
})

const handleDomainError = (c: Context, error: DomainError) => {
  const body = toJson(error.message, error instanceof Error ? { name: error.name } : undefined)
  return c.json(body, error.status)
}

const handleHttpException = (c: Context, error: HTTPException) => {
  return error.getResponse()
}

export const registerErrorHandler = (app: Pick<OpenAPIHono<{ Variables: AuthVariables }>, 'onError'>) => {
  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return handleDomainError(c, err)
    }
    if ('getResponse' in err && typeof err.getResponse === 'function') {
      return handleHttpException(c, err as HTTPException)
    }
    console.error('[UnhandledError]', err)
    return c.json(toJson('Internal Server Error'), 500)
  })
}
