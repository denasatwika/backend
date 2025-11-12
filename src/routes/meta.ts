import { OpenAPIHono } from '@hono/zod-openapi'
import { z } from '@hono/zod-openapi'
import {
  ChainConfigResponseSchema,
  MetaController,
  MetaPrepareRequestSchema,
  MetaPrepareResponseSchema,
  MetaSubmitRequestSchema,
  MetaSubmitResponseSchema,
} from '../controllers/meta.controller'
import type { AuthVariables } from '../types/hono'

export const registerMetaRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new MetaController()

  app.openapi(
    {
      method: 'get',
      path: '/chain/config',
      tags: ['Chain'],
      responses: {
        200: {
          description: 'Chain configuration',
          content: { 'application/json': { schema: ChainConfigResponseSchema } },
        },
      },
    },
    (c) => controller.config(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/meta/prepare',
      tags: ['Chain'],
      request: {
        body: { required: true, content: { 'application/json': { schema: MetaPrepareRequestSchema } } },
      },
      responses: {
        200: {
          description: 'Prepared typed data for ForwardRequest',
          content: { 'application/json': { schema: MetaPrepareResponseSchema } },
        },
      },
    },
    (c) => controller.prepare(c),
  )

  app.openapi(
    {
      method: 'post',
      path: '/meta/submit',
      tags: ['Chain'],
      request: {
        body: { required: true, content: { 'application/json': { schema: MetaSubmitRequestSchema } } },
      },
      responses: {
        200: {
          description: 'Meta-transaction forwarded to chain',
          content: { 'application/json': { schema: MetaSubmitResponseSchema } },
        },
      },
    },
    (c) => controller.submit(c),
  )
}
